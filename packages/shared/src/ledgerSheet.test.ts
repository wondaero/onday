import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledgerDupKey, ledgerToSheetRows, parseDirection, parseEventType, parseLedgerSheet, parseSheetDate, LEDGER_SHEET_COLUMNS, LEDGER_SHEET_EXAMPLES } from './ledgerSheet.ts';

test('구분 표기', () => {
  for (const v of ['냄', '줌', '보냄', '낸 돈', '지출']) assert.equal(parseDirection(v), 'given', v);
  for (const v of ['받음', '받은 돈', '수입']) assert.equal(parseDirection(v), 'received', v);
  assert.equal(parseDirection('?'), null);
});

test('행사 표기', () => {
  assert.equal(parseEventType('결혼'), 'wedding');
  assert.equal(parseEventType('부친상'), 'funeral');
  assert.equal(parseEventType('돌'), 'first_birthday');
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
    event_type: null, event_date: null, group_label: '회사', memo: null,
  });
  assert.equal(r.rows[1]!.draft!.amount, 50000);
  assert.equal(r.rows[1]!.draft!.memo, '식권 2장');
  assert.equal(r.rows[2]!.draft, null); // 금액·선물 없음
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
    memo: '메모', contribution_id: null, group_label: '회사', created_at: '',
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
