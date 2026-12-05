/**
 * 장부 엑셀 올리기·내려받기용 변환 (파일 읽기·쓰기는 웹에서, 여기서는 표 ↔ 장부 기록만).
 * 사람들이 손으로 정리한 엑셀은 제각각이므로 머리글 이름·구분 표기·날짜 형식을 너그럽게 읽는다.
 */
import { EVENT_TYPE_META, type EventType } from './events.ts';
import { normalizePhone, parseAmount } from './format.ts';
import type { LedgerDirection, LedgerEntry } from './db.ts';

export type SheetCell = string | number | boolean | Date | null | undefined;

/** 내려받기·양식의 열 순서 (올릴 때도 이 이름을 가장 잘 알아듣는다) */
export const LEDGER_SHEET_COLUMNS = ['구분', '이름', '금액', '행사', '날짜', '관계', '전화번호', '선물', '메모'] as const;

type Field = 'direction' | 'name' | 'amount' | 'event_type' | 'date' | 'group' | 'phone' | 'gift' | 'memo';

/** 머리글 별칭. 공백·괄호 내용은 지우고 비교한다 ("금액(원)" → "금액") */
const ALIASES: Record<Field, string[]> = {
  direction: ['구분', '방향', '주고받음', '주고받은', '입출', '수입지출', '줌받음'],
  name: ['이름', '성명', '성함', '상대', '상대방', '보낸사람', '받은사람', '보낸분', '받은분', '하객', '하객명', '조문객'],
  amount: ['금액', '액수', '축의금', '조의금', '부의금', '부조금', '돈'],
  event_type: ['행사', '행사종류', '경조사', '경조사종류', '종류'],
  date: ['날짜', '일자', '행사일', '날자', '일시', '연월일'],
  group: ['관계', '그룹', '소속', '분류'],
  phone: ['전화번호', '연락처', '휴대폰', '핸드폰', '전화', '휴대전화'],
  gift: ['선물', '물품', '현금외'],
  memo: ['메모', '비고', '참고', '기타'],
};

const normHeader = (v: SheetCell) => String(v ?? '').replace(/\s|\(.*?\)|\[.*?\]/g, '').toLowerCase();

function fieldOf(header: SheetCell): Field | null {
  const h = normHeader(header);
  if (!h) return null;
  for (const [f, names] of Object.entries(ALIASES) as Array<[Field, string[]]>) if (names.includes(h)) return f;
  return null;
}

/** "냄/줌/보냄/드림/지출" → given, "받음/수입" → received */
export function parseDirection(v: SheetCell): LedgerDirection | null {
  const s = String(v ?? '').replace(/\s/g, '');
  if (!s) return null;
  if (/받|수입|received|^in$/i.test(s)) return 'received';
  if (/냄|줌|보냄|드림|낸|준|지출|given|^out$/i.test(s)) return 'given';
  return null;
}

/** "결혼/웨딩", "장례/부친상", "돌", "칠순/회갑" … → 행사 종류. 읽을 수 없으면 null */
export function parseEventType(v: SheetCell): EventType | null {
  const s = String(v ?? '').replace(/\s/g, '');
  if (!s) return null;
  for (const [t, m] of Object.entries(EVENT_TYPE_META) as Array<[EventType, { label: string }]>) if (m.label.replace(/\s/g, '') === s) return t;
  if (/결혼|웨딩|혼례|혼사|예식/.test(s)) return 'wedding';
  if (/장례|부고|조의|부의|문상|조문|별세|.+상$/.test(s)) return 'funeral';
  if (/돌/.test(s)) return 'first_birthday';
  if (/칠순|팔순|회갑|환갑|고희|구순|산수|미수/.test(s)) return 'seventieth_eightieth';
  if (/개업|개원|창업/.test(s)) return 'opening';
  if (/출산|백일|순산/.test(s)) return 'birth';
  return 'other';
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number): string | null => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/**
 * 날짜 → 'YYYY-MM-DD'. 엑셀 날짜 칸(Date), 엑셀 일련번호, "2024.5.3", "24-05-03", "2024년 5월 3일" 등.
 * 엑셀 날짜 칸은 읽기 라이브러리가 UTC 자정 Date로 주므로 UTC 기준으로 꺼낸다.
 */
export function parseSheetDate(v: SheetCell, now = new Date()): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number') {
    if (v < 1 || v > 80000) return null; // 엑셀 일련번호 (1900 체계)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const m = /(\d{2,4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(String(v));
  if (!m) {
    const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(String(v).trim());
    return compact ? ymd(+compact[1]!, +compact[2]!, +compact[3]!) : null;
  }
  let y = +m[1]!;
  if (y < 100) y += y <= now.getFullYear() % 100 ? 2000 : 1900;
  return ymd(y, +m[2]!, +m[3]!);
}

function parseSheetAmount(v: SheetCell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  return parseAmount(String(v ?? ''));
}

const text = (v: SheetCell) => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

export type LedgerDraft = Pick<
  LedgerEntry,
  'direction' | 'counterpart_name' | 'counterpart_phone' | 'amount' | 'gift_note' | 'event_type' | 'event_date' | 'group_label' | 'memo'
>;

export interface ParsedSheetRow {
  /** 엑셀 행 번호 (1부터, 머리글 포함) */
  rowNumber: number;
  draft: LedgerDraft | null;
  errors: string[];
  warnings: string[];
}

export interface ParsedSheet {
  /** 알아들은 열 (머리글 → 항목) */
  columns: Array<{ header: string; field: Field | null }>;
  hasDirectionColumn: boolean;
  rows: ParsedSheetRow[];
}

export const EXAMPLE_PREFIX = '(예시)';

/**
 * 표 → 장부 기록 초안. 머리글 행은 위 10줄 안에서 '이름'과 다른 항목 1개 이상이 있는 첫 줄.
 * defaultDirection: '구분' 열이 없거나 비었을 때 쓸 방향 (예: 결혼식 방명록은 전부 '받음').
 */
export function parseLedgerSheet(data: SheetCell[][], defaultDirection: LedgerDirection | null): ParsedSheet | { error: string } {
  const headerIdx = data.slice(0, 10).findIndex((r) => {
    const fs = r.map(fieldOf);
    return fs.includes('name') && fs.filter(Boolean).length >= 2;
  });
  if (headerIdx < 0) return { error: "머리글 줄을 찾지 못했어요. 첫 줄에 '이름', '금액' 같은 제목을 적어 주세요." };

  const header = data[headerIdx]!;
  const fields = header.map(fieldOf);
  const col = (f: Field) => fields.indexOf(f);
  const at = (r: SheetCell[], f: Field) => (col(f) >= 0 ? r[col(f)] : undefined);
  const hasDirectionColumn = col('direction') >= 0;

  const rows: ParsedSheetRow[] = [];
  data.slice(headerIdx + 1).forEach((r, i) => {
    const rowNumber = headerIdx + 2 + i;
    if (r.every((c) => text(c) === '')) return; // 빈 줄
    const name = text(at(r, 'name'));
    if (name.startsWith(EXAMPLE_PREFIX)) return; // 양식의 예시 줄
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!name) errors.push('이름이 비어 있어요');
    const dirRaw = at(r, 'direction');
    let direction = parseDirection(dirRaw);
    if (!direction) {
      if (text(dirRaw)) errors.push(`구분 '${text(dirRaw)}'을(를) 모르겠어요 (냄/받음)`);
      else if (defaultDirection) direction = defaultDirection;
      else errors.push('구분(냄/받음)이 비어 있어요');
    }
    const amountRaw = at(r, 'amount');
    const amount = parseSheetAmount(amountRaw);
    if (text(amountRaw) && amount == null) errors.push(`금액 '${text(amountRaw)}'을(를) 읽지 못했어요`);
    const gift = text(at(r, 'gift'));
    if (amount == null && !gift && !text(amountRaw)) errors.push('금액이나 선물 중 하나는 있어야 해요');

    const dateRaw = at(r, 'date');
    const date = parseSheetDate(dateRaw ?? null);
    if (text(dateRaw) && !date) warnings.push(`날짜 '${text(dateRaw)}'을(를) 읽지 못해 비워 둡니다`);
    const typeRaw = at(r, 'event_type');
    const eventType = parseEventType(typeRaw ?? null);
    const phoneRaw = text(at(r, 'phone'));
    const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
    if (phoneRaw && !/^0\d{8,10}$/.test(phone)) warnings.push(`전화번호 '${phoneRaw}' 형식이 이상해 비워 둡니다`);

    rows.push({
      rowNumber,
      errors,
      warnings,
      draft: errors.length
        ? null
        : {
            direction: direction!,
            counterpart_name: name.slice(0, 50),
            counterpart_phone: /^0\d{8,10}$/.test(phone) ? phone : null,
            amount,
            gift_note: gift || null,
            event_type: eventType,
            event_date: date,
            group_label: text(at(r, 'group')) || null,
            memo: [eventType === 'other' && text(typeRaw) ? text(typeRaw) : '', text(at(r, 'memo'))].filter(Boolean).join(' · ') || null,
          },
    });
  });

  return { columns: header.map((h, i) => ({ header: text(h), field: fields[i] ?? null })), hasDirectionColumn, rows };
}

/** 이미 장부에 있는 기록과 같은지 (같은 파일을 두 번 올리는 경우 대비) */
export function ledgerDupKey(e: Pick<LedgerEntry, 'direction' | 'counterpart_name' | 'amount' | 'event_date'>): string {
  return [e.direction, e.counterpart_name.trim(), e.amount ?? '', e.event_date ?? ''].join('|');
}

/** 장부 → 표 (내려받기). 다시 올려도 그대로 읽히는 형식 */
export function ledgerToSheetRows(entries: LedgerEntry[]): Array<Array<string | number | null>> {
  return entries.map((e) => [
    e.direction === 'given' ? '냄' : '받음',
    e.counterpart_name,
    e.amount,
    e.event_type ? EVENT_TYPE_META[e.event_type].label : '',
    e.event_date ?? '',
    e.group_label ?? '',
    e.counterpart_phone ?? '',
    e.gift_note ?? '',
    e.memo ?? '',
  ]);
}

/** 양식에 넣는 예시 줄 (올릴 때 자동으로 건너뜀) */
export const LEDGER_SHEET_EXAMPLES: Array<Array<string | number>> = [
  ['받음', `${EXAMPLE_PREFIX} 홍길동`, 100000, '결혼식', '2024-05-04', '회사', '010-1234-5678', '', ''],
  ['냄', `${EXAMPLE_PREFIX} 김영희`, 50000, '장례식', '2023-11-20', '대학 동기', '', '', '부친상'],
  ['받음', `${EXAMPLE_PREFIX} 박철수`, '', '돌잔치', '2022-03-12', '친척', '', '금반지 1돈', ''],
];
