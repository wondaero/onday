/**
 * 장부 엑셀 올리기·내려받기용 변환 (파일 읽기·쓰기는 웹에서, 여기서는 표 ↔ 장부 기록만).
 * 사람들이 손으로 정리한 엑셀은 제각각이므로 머리글 이름·구분 표기·날짜 형식을 너그럽게 읽는다.
 */
import { EVENT_TYPE_META, eventTypeLabel, type EventType } from './events.ts';
import { normalizePhone, parseAmount } from './format.ts';
import type { DatePrecision, LedgerDirection, LedgerEntry } from './db.ts';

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
  if (/생일|생신|버스데이/.test(s)) return 'birthday';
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

/**
 * 날짜 + 정확도. 연도만("2019", "2019년쯤") → 그해 1월 1일·year, 연월("2019.5", "2019년 5월") → 그달 1일·month.
 * 정확한 날짜는 parseSheetDate와 같다.
 */
export function parseSheetDateFuzzy(v: SheetCell, now = new Date()): { date: string; precision: DatePrecision } | null {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1900 && v <= 2100) return { date: ymd(v, 1, 1)!, precision: 'year' };
  const exact = parseSheetDate(v, now);
  if (exact) return { date: exact, precision: 'day' };
  if (typeof v !== 'string') return null;
  const t = v.trim();
  const ym = /^(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*월?\s*(쯤|경|무렵)?$/.exec(t);
  if (ym) {
    const d = ymd(+ym[1]!, +ym[2]!, 1);
    return d ? { date: d, precision: 'month' } : null;
  }
  const y = /^(\d{4})\s*년?\s*(쯤|경|무렵|정도)?$/.exec(t);
  if (y && +y[1]! >= 1900 && +y[1]! <= 2100) return { date: ymd(+y[1]!, 1, 1)!, precision: 'year' };
  return null;
}

/** 금액 칸에 "모름", "?", "기억 안 남"처럼 적은 경우 */
const UNKNOWN_AMOUNT = /^(모름|몰라|모르겠|기억\s*안|기억\s*없|\?+|-)/;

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
> &
  Partial<Pick<LedgerEntry, 'date_precision' | 'needs_check' | 'custom_type'>>;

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
    const amountUnknown = UNKNOWN_AMOUNT.test(text(amountRaw));
    const amount = amountUnknown ? null : parseSheetAmount(amountRaw);
    if (text(amountRaw) && !amountUnknown && amount == null) errors.push(`금액 '${text(amountRaw)}'을(를) 읽지 못했어요`);
    const gift = text(at(r, 'gift'));
    // 금액·선물이 모두 없으면 '금액 모름'으로 올리고 확인 필요로 표시한다
    if (amount == null && !gift && !amountUnknown && !text(amountRaw)) warnings.push("금액이 없어 '금액 모름 · 확인 필요'로 올려요");

    const dateRaw = at(r, 'date');
    const when = parseSheetDateFuzzy(dateRaw ?? null);
    if (text(dateRaw) && !when) warnings.push(`날짜 '${text(dateRaw)}'을(를) 읽지 못해 비워 둡니다`);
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
            // '기타'로 읽힌 행사 이름은 그대로 남긴다 (20자까지, 넘으면 메모로)
            custom_type: eventType === 'other' && text(typeRaw) && text(typeRaw).length <= 20 ? text(typeRaw) : null,
            event_date: when?.date ?? null,
            date_precision: when?.precision ?? 'day',
            needs_check: amount == null && !gift,
            group_label: text(at(r, 'group')) || null,
            memo: [eventType === 'other' && text(typeRaw).length > 20 ? text(typeRaw) : '', text(at(r, 'memo'))].filter(Boolean).join(' · ') || null,
          },
    });
  });

  return { columns: header.map((h, i) => ({ header: text(h), field: fields[i] ?? null })), hasDirectionColumn, rows };
}

type DupFields = Pick<LedgerEntry, 'direction' | 'counterpart_name' | 'group_label' | 'counterpart_phone' | 'amount' | 'event_date'>;

/** 같은 줄인지 (같은 파일을 두 번 올리는 경우 대비): 구분·이름·관계·번호·금액·날짜가 모두 같으면 */
export function ledgerDupKey(e: DupFields): string {
  return [e.direction, e.counterpart_name.trim(), e.group_label?.trim() ?? '', e.counterpart_phone ?? '', e.amount ?? '', e.event_date ?? ''].join('|');
}

/**
 * 올릴 줄 중 새로 넣을 것만. 같은 파일을 다시 올리는 실수는 막고, 파일 안의 같은 줄(동명이인)은 지우지 않는다.
 *  - 파일 안끼리는 비교하지 않는다: 방명록 한 줄 = 한 사람 (김민준·신랑 친구·5만이 두 줄이면 두 사람)
 *  - 이미 있는 기록과는 '개수'로 비교한다: 같은 줄이 이미 2건 있으면 파일의 같은 줄 2건까지는 건너뛰고 그 넘는 것만 넣는다
 */
export function pickNewDrafts<T extends DupFields>(drafts: T[], existing: DupFields[]): { fresh: T[]; skipped: number } {
  const left = new Map<string, number>();
  for (const e of existing) {
    const k = ledgerDupKey(e);
    left.set(k, (left.get(k) ?? 0) + 1);
  }
  const fresh: T[] = [];
  let skipped = 0;
  for (const d of drafts) {
    const k = ledgerDupKey(d);
    const n = left.get(k) ?? 0;
    if (n > 0) {
      left.set(k, n - 1);
      skipped++;
    } else fresh.push(d);
  }
  return { fresh, skipped };
}

/** 장부 → 표 (내려받기). 다시 올려도 그대로 읽히는 형식 */
export function ledgerToSheetRows(entries: LedgerEntry[]): Array<Array<string | number | null>> {
  return entries.map((e) => [
    e.direction === 'given' ? '보냄' : '받음',
    e.counterpart_name,
    e.amount ?? (e.gift_note ? null : '모름'),
    e.event_type ? eventTypeLabel(e.event_type, e.custom_type) : '',
    sheetDate(e),
    e.group_label ?? '',
    e.counterpart_phone ?? '',
    e.gift_note ?? '',
    e.memo ?? '',
  ]);
}

/** 정확도에 맞춘 날짜 칸: "2024-05-03" / "2019.5" / "2019" (다시 올리면 같은 정확도로 읽힌다) */
function sheetDate(e: Pick<LedgerEntry, 'event_date' | 'date_precision'>): string {
  if (!e.event_date) return '';
  const [y, m] = e.event_date.split('-');
  if (e.date_precision === 'year') return y!;
  if (e.date_precision === 'month') return `${y}.${Number(m)}`;
  return e.event_date;
}

/**
 * 올리는 곳에 맞춘 빈 양식 (예시 줄은 올릴 때 자동으로 건너뜀)
 *  - given: 지인 경조사에 낸 기록. 모두 '냄'이라 구분 열 없음
 *  - received: 내 경조사의 하객 명단. 행사·날짜는 그 행사 것으로 채우므로 열 없음
 */
export function ledgerSheetTemplate(kind: 'given' | 'received'): { columns: string[]; rows: Array<Array<string | number>>; widths: number[] } {
  if (kind === 'received')
    return {
      columns: ['이름', '금액', '관계', '전화번호', '선물', '메모'],
      rows: [
        [`${EXAMPLE_PREFIX} 홍길동`, 100000, '회사', '010-1234-5678', '', ''],
        [`${EXAMPLE_PREFIX} 박철수`, '', '친척', '', '금반지 1돈', ''],
      ],
      widths: [14, 12, 12, 15, 14, 20],
    };
  return {
    columns: ['이름', '금액', '행사', '날짜', '관계', '전화번호', '선물', '메모'],
    rows: [
      [`${EXAMPLE_PREFIX} 김영희`, 50000, '장례식', '2023-11-20', '대학 동기', '', '', '부친상'],
      [`${EXAMPLE_PREFIX} 이민준`, 100000, '결혼식', '2024.5', '회사', '', '', '날짜는 2024.5처럼 달까지만 적어도 돼요'],
      [`${EXAMPLE_PREFIX} 최수진`, '', '돌잔치', '2022', '친척', '', '금반지 1돈', ''],
    ],
    widths: [14, 12, 10, 12, 12, 15, 14, 24],
  };
}

/** 양식에 넣는 예시 줄 (올릴 때 자동으로 건너뜀) */
export const LEDGER_SHEET_EXAMPLES: Array<Array<string | number>> = [
  ['받음', `${EXAMPLE_PREFIX} 홍길동`, 100000, '결혼식', '2024-05-04', '회사', '010-1234-5678', '', ''],
  ['보냄', `${EXAMPLE_PREFIX} 김영희`, 50000, '장례식', '2023-11-20', '대학 동기', '', '', '부친상'],
  ['받음', `${EXAMPLE_PREFIX} 박철수`, '', '돌잔치', '2022-03-12', '친척', '', '금반지 1돈', ''],
];

/** 하객 명단 올리기에서 비교할 이미 있는 분: 내 장부의 받은 기록, 또는 QR로 들어와 확인을 기다리는 기록 */
export interface ImportCandidate {
  kind: 'ledger' | 'pending';
  id: string;
  name: string;
  phone: string | null;
  amount: number | null;
  /** 장부 기록이면 ledgerDupKey: 같은 파일 재업로드로 이미 짝지어진 기록은 다시 후보로 쓰지 않는다 */
  key?: string;
}

export interface ImportOverlap<T> {
  draft: T;
  /** 이미 있는 분 후보 (없으면 새 기록) */
  match: ImportCandidate | null;
  /** 금액까지 같은지 (기본 선택을 정할 때 쓴다) */
  sameAmount: boolean;
}

const nameKey = (s: string) => s.replace(/\s/g, '');

/**
 * 하객 명단 올리기: 같은 파일 재업로드(완전히 같은 줄)는 개수로 건너뛰고, 남은 줄은 이미 있는 분과 겹치는지 본다.
 *  - 이름(띄어쓰기 무시)이 같아야 후보. 번호가 둘 다 있는데 다르면 다른 사람 (같은 사람 판단 규칙)
 *  - 후보 한 명은 한 줄에만 짝짓는다 (동명이인 두 줄이면 하나만 겹침, 나머지는 새 기록)
 *  - QR로 들어와 확인을 기다리는 기록을 먼저 본다: 방명록과 맞춰 '확인'하는 게 이 화면의 쓰임이므로
 *  - 프로그램은 정하지 않는다: 겹친 줄은 사용자가 확인 처리·건너뛰기·따로 저장 중 고른다
 */
export function classifyImport<T extends DupFields>(
  drafts: T[],
  existing: DupFields[],
  candidates: ImportCandidate[],
): { skipped: number; rows: Array<ImportOverlap<T>> } {
  const { fresh, skipped } = pickNewDrafts(drafts, existing);
  const used = new Set<string>();
  // 완전히 같은 줄로 건너뛴 만큼 그 장부 기록은 이미 짝지어졌다
  const consumed = new Map<string, number>();
  const freshSet = new Set(fresh);
  for (const d of drafts) if (!freshSet.has(d)) consumed.set(ledgerDupKey(d), (consumed.get(ledgerDupKey(d)) ?? 0) + 1);
  for (const c of candidates) {
    const n = c.key ? consumed.get(c.key) ?? 0 : 0;
    if (c.kind === 'ledger' && n > 0) {
      used.add(c.kind + c.id);
      consumed.set(c.key!, n - 1);
    }
  }
  const order = [...candidates.filter((c) => c.kind === 'pending'), ...candidates.filter((c) => c.kind === 'ledger')];
  const rows = fresh.map((d) => {
    const k = nameKey(d.counterpart_name);
    const m =
      order.find((c) => !used.has(c.kind + c.id) && nameKey(c.name) === k && !(c.phone && d.counterpart_phone && c.phone !== d.counterpart_phone)) ?? null;
    if (m) used.add(m.kind + m.id);
    return { draft: d, match: m, sameAmount: !!m && m.amount != null && m.amount === d.amount };
  });
  return { skipped, rows };
}
