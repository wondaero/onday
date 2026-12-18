import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyImport, ledgerDupKey, pickNewDrafts, ledgerToSheetRows, parseDirection, parseEventType, parseLedgerSheet, parseSheetDate, parseSheetDateFuzzy, LEDGER_SHEET_COLUMNS, LEDGER_SHEET_EXAMPLES, ledgerSheetTemplate } from './ledgerSheet.ts';
import { describeHistoryForOwner } from './history.ts';
import type { LedgerEntry } from './db.ts';

const entry = (): LedgerEntry => ({
  id: 'x', owner_id: 'o', counterpart_name: '김민수', counterpart_phone: null, counterpart_profile_id: null,
  direction: 'given', amount: 100000, gift_note: null, event_type: 'wedding', event_date: '2024-05-04',
  date_precision: 'day', needs_check: false, memo: null, contribution_id: null, group_label: null, method: null, method_note: null, contact_id: null, event_id: null, created_at: '',
});

test('구분 표기', () => {
  for (const v of ['냄', '줌', '보냄', '낸 돈', '지출']) assert.equal(parseDirection(v), 'given', v);
  for (const v of ['받음', '받은 돈', '수입']) assert.equal(parseDirection(v), 'received', v);
  assert.equal(parseDirection('?'), null);
});

test('행사 표기', () => {
  assert.equal(parseEventType('결혼'), 'wedding');
  assert.equal(parseEventType('부친상'), 'funeral');
  assert.equal(parseEventType('돌'), 'first_birthday');
  assert.equal(parseEventType('생일'), 'birthday');
  assert.equal(parseEventType('어머니 생신'), 'birthday');
  assert.equal(parseEventType('첫돌 생일'), 'first_birthday');
  assert.equal(parseEventType('칠순·팔순'), 'seventieth_eightieth');
  assert.equal(parseEventType('승진'), 'other');
  assert.equal(parseEventType(''), null);
});

test('날짜 형식', () => {
  const now = new Date('2026-12-05T00:00:00Z');
  assert.equal(parseSheetDate(new Date(Date.UTC(2024, 4, 3)), now), '2024-05-03');
  assert.equal(parseSheetDate(45415, now), '2024-05-03'); // 45292 = 2024-01-01 // 엑셀 일련번호
  assert.equal(parseSheetDate('2024.5.3', now), '2024-05-03');
  assert.equal(parseSheetDate('24-05-03', now), '2024-05-03');
  assert.equal(parseSheetDate('98/1/2', now), '1998-01-02');
  assert.equal(parseSheetDate('2024년 5월 3일', now), '2024-05-03');
  assert.equal(parseSheetDate('20240503', now), '2024-05-03');
  assert.equal(parseSheetDate('2024.2.30', now), null);
  assert.equal(parseSheetDate('작년 봄', now), null);
});

test('손으로 만든 방명록: 제목 줄 위에 메모, 구분 열 없음 → 기본 방향', () => {
  const r = parseLedgerSheet(
    [
      ['우리 결혼식 축의금'],
      ['성함', '축의금(원)', '관계', '비고'],
      ['김철수', '100,000', '회사', ''],
      ['이영희', '5만', '', '식권 2장'],
      ['', '', '', ''],
      ['박민수', '', '', ''],
    ],
    'received',
  );
  assert.ok(!('error' in r));
  if ('error' in r) return;
  assert.equal(r.hasDirectionColumn, false);
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0]!.draft, {
    direction: 'received', counterpart_name: '김철수', counterpart_phone: null, amount: 100000, gift_note: null,
    event_type: null, custom_type: null, event_date: null, date_precision: 'day', needs_check: false, group_label: '회사', memo: null,
  });
  assert.equal(r.rows[1]!.draft!.amount, 50000);
  assert.equal(r.rows[1]!.draft!.memo, '식권 2장');
  // 금액·선물 없음 → 버리지 않고 '금액 모름 · 확인 필요'로 올린다
  assert.equal(r.rows[2]!.draft!.amount, null);
  assert.equal(r.rows[2]!.draft!.needs_check, true);
  assert.equal(r.rows[2]!.rowNumber, 6);
});

test('구분 열이 없고 기본 방향도 없으면 오류', () => {
  const r = parseLedgerSheet([['이름', '금액'], ['김철수', 1000]], null);
  if ('error' in r) assert.fail();
  assert.match(r.rows[0]!.errors[0]!, /구분/);
});

test('머리글 없음', () => {
  const r = parseLedgerSheet([['김철수', 100000]], 'received');
  assert.ok('error' in r);
});

test('내려받은 파일을 다시 올리면 같은 기록 (예시 줄은 건너뜀)', () => {
  const entry = {
    id: 'x', owner_id: 'o', counterpart_name: '김민수', counterpart_phone: '01012345678', counterpart_profile_id: null,
    direction: 'given' as const, amount: 100000, gift_note: null, event_type: 'wedding' as const, event_date: '2024-05-04',
    memo: '메모', contribution_id: null, group_label: '회사', method: null, method_note: null, contact_id: null, event_id: null, created_at: '', date_precision: 'day' as const, needs_check: false,
  };
  const sheet = [[...LEDGER_SHEET_COLUMNS], ...LEDGER_SHEET_EXAMPLES, ...ledgerToSheetRows([entry])];
  const r = parseLedgerSheet(sheet, null);
  if ('error' in r) assert.fail(r.error);
  assert.equal(r.rows.length, 1);
  const d = r.rows[0]!.draft!;
  assert.equal(ledgerDupKey(d), ledgerDupKey(entry));
  assert.equal(d.counterpart_phone, '01012345678');
  assert.equal(d.group_label, '회사');
  assert.equal(d.event_type, 'wedding');
});

import { decodeCsvBytes, parseCsv } from './csv.ts';
test('CSV: 따옴표·줄바꿈·EUC-KR', () => {
  assert.deepEqual(parseCsv('이름,금액,메모\r\n김철수,"100,000","식권 ""2""장\n추가"\n'), [
    ['이름', '금액', '메모'],
    ['김철수', '100,000', '식권 "2"장\n추가'],
  ]);
  // '김' in EUC-KR = 0xB1 0xE8
  assert.equal(decodeCsvBytes(new Uint8Array([0xb1, 0xe8])), '김');
  assert.equal(decodeCsvBytes(new TextEncoder().encode('﻿김')), '김');
});

test('기억이 흐린 날짜·금액', () => {
  const now = new Date('2026-12-06T00:00:00Z');
  assert.deepEqual(parseSheetDateFuzzy('2019', now), { date: '2019-01-01', precision: 'year' });
  assert.deepEqual(parseSheetDateFuzzy(2019, now), { date: '2019-01-01', precision: 'year' });
  assert.deepEqual(parseSheetDateFuzzy('2019년쯤', now), { date: '2019-01-01', precision: 'year' });
  assert.deepEqual(parseSheetDateFuzzy('2019.5', now), { date: '2019-05-01', precision: 'month' });
  assert.deepEqual(parseSheetDateFuzzy('2019년 5월쯤', now), { date: '2019-05-01', precision: 'month' });
  assert.deepEqual(parseSheetDateFuzzy('2024.5.3', now), { date: '2024-05-03', precision: 'day' });
  assert.equal(parseSheetDateFuzzy('작년 봄', now), null);

  const parsed = parseLedgerSheet(
    [
      ['구분', '이름', '금액', '날짜'],
      ['냄', '박지훈', '모름', '2019'],
      ['냄', '이영희', '', '2018.10'],
    ],
    null,
  );
  assert.ok(!('error' in parsed));
  const [a, b] = parsed.rows;
  assert.equal(a!.draft!.amount, null);
  assert.equal(a!.draft!.needs_check, true);
  assert.equal(a!.draft!.date_precision, 'year');
  assert.equal(b!.draft!.date_precision, 'month');
  assert.equal(b!.warnings.length, 1);
  // 내려받기 → 다시 올리기: 정확도 유지
  const rows = ledgerToSheetRows([{ ...entry(), amount: null, event_date: '2019-01-01', date_precision: 'year', needs_check: true }]);
  assert.equal(rows[0]![2], '모름');
  assert.equal(rows[0]![4], '2019');
  assert.equal(describeHistoryForOwner({ direction: 'given', amount: null, gift_note: null, event_type: 'wedding', event_date: '2019-01-01', date_precision: 'year' }), '2019년쯤 결혼식 · 보냄 (금액 모름)');
});

test('올리는 곳별 양식: 예시는 건너뛰고, 구분 열 없이 기본 방향으로 읽힌다', () => {
  for (const kind of ['given', 'received'] as const) {
    const t = ledgerSheetTemplate(kind);
    const r = parseLedgerSheet([t.columns, ...t.rows, ['실제 사람', 30000, ...t.columns.slice(2).map(() => '')]], kind);
    assert.ok(!('error' in r), JSON.stringify(r));
    if ('error' in r) continue;
    assert.equal(r.rows.length, 1);
    assert.deepEqual(r.rows[0]!.errors, []);
    assert.equal(r.rows[0]!.draft!.direction, kind);
  }
});

test('엑셀 올리기: 파일 안 동명이인은 모두 넣고, 같은 파일을 다시 올리면 건너뛴다', () => {
  const row = (name: string, group: string | null, amount: number, phone: string | null = null) => ({
    direction: 'received' as const, counterpart_name: name, group_label: group, counterpart_phone: phone, amount, event_date: '2027-05-01',
  });
  const file = [row('김민준', '신랑 친구', 50000), row('김민준', '신랑 친구', 50000), row('김민준', '신랑 친구', 100000), row('이서연', null, 100000)];
  // 처음: 파일 안 같은 줄(김민준 5만 ×2)도 모두 새 기록
  const first = pickNewDrafts(file, []);
  assert.equal(first.fresh.length, 4);
  assert.equal(first.skipped, 0);
  // 같은 파일을 또 올리면 0건
  const again = pickNewDrafts(file, first.fresh);
  assert.equal(again.fresh.length, 0);
  assert.equal(again.skipped, 4);
  // 한 줄 더 붙인 파일: 늘어난 줄만
  const more = pickNewDrafts([...file, row('김민준', '신랑 친구', 50000)], first.fresh);
  assert.equal(more.fresh.length, 1);
  // 관계·번호가 다르면 다른 줄
  assert.notEqual(ledgerDupKey(row('김민준', '신랑 친구', 50000)), ledgerDupKey(row('김민준', '신부 친구', 50000)));
  assert.notEqual(ledgerDupKey(row('김민준', null, 50000, '01011112222')), ledgerDupKey(row('김민준', null, 50000, '01033334444')));
});

test("'기타' 행사 이름은 custom_type으로, 20자 넘으면 메모로", () => {
  const r = parseLedgerSheet(
    [
      ['이름', '금액', '행사'],
      ['김철수', '5만', '집들이'],
      ['이영희', '3만', '아주아주아주아주아주아주아주아주긴행사이름입니다'],
    ],
    'given',
  );
  if ('error' in r) throw new Error(r.error);
  assert.equal(r.rows[0]!.draft!.event_type, 'other');
  assert.equal(r.rows[0]!.draft!.custom_type, '집들이');
  assert.equal(r.rows[0]!.draft!.memo, null);
  assert.equal(r.rows[1]!.draft!.custom_type, null);
  assert.equal(r.rows[1]!.draft!.memo, '아주아주아주아주아주아주아주아주긴행사이름입니다');
});

test('하객 명단 올리기: 이미 있는 분과 겹침 (QR 대기 먼저, 한 분은 한 줄에만, 번호 다르면 다른 사람)', () => {
  const d = (name: string, amount: number | null, phone: string | null = null) => ({
    direction: 'received' as const, counterpart_name: name, counterpart_phone: phone, amount, event_date: '2026-05-01', group_label: null,
  });
  const existing = [d('정확히', 50000)];
  const cands = [
    { kind: 'ledger' as const, id: 'l1', name: '김철수', phone: null, amount: 100000 },
    { kind: 'pending' as const, id: 'p1', name: '김 철수', phone: null, amount: 100000 },
    { kind: 'ledger' as const, id: 'l2', name: '이영희', phone: '01011112222', amount: 30000 },
  ];
  const r = classifyImport([d('정확히', 50000), d('김철수', 100000), d('김철수', 50000), d('김철수', 70000), d('이영희', 30000, '01099998888'), d('박민수', 10000)], existing, cands);
  assert.equal(r.skipped, 1);
  assert.deepEqual(
    r.rows.map((x) => [x.draft.counterpart_name, x.match?.id ?? null, x.sameAmount]),
    [
      ['김철수', 'p1', true],
      ['김철수', 'l1', false],
      ['김철수', null, false],
      ['이영희', null, false],
      ['박민수', null, false],
    ],
  );
});

test('하객 명단 올리기: 재업로드로 건너뛴 줄이 쓴 기록은 동명이인 줄의 후보가 되지 않음', () => {
  const d = { direction: 'received' as const, counterpart_name: '김철수', counterpart_phone: null, amount: 100000, event_date: '2026-05-01', group_label: null };
  const r = classifyImport([d, { ...d }], [d], [{ kind: 'ledger', id: 'l1', name: '김철수', phone: null, amount: 100000, key: ledgerDupKey(d) }]);
  assert.equal(r.skipped, 1);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0]!.match, null);
});
