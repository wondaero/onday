import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatWonShort, parseAmount, readWonKorean, toE164KR, isOlderThanYears } from './format.ts';
import { sanitizeRemitLink } from './remit.ts';
import { describeHistoryForRecipient } from './history.ts';

test('parseAmount keeps digits only', () => {
  assert.equal(parseAmount('100,000원'), 100000);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount('10만'), 100000);
  assert.equal(parseAmount('10만 원'), 100000);
  assert.equal(parseAmount('5만5천'), 55000);
  assert.equal(parseAmount('1억'), 100000000);
  assert.equal(parseAmount('만'), null);
});

test('formatWonShort', () => {
  assert.equal(formatWonShort(100000), '10만 원');
  assert.equal(formatWonShort(12345), '12,345원');
});

test('toE164KR', () => {
  assert.equal(toE164KR('010-1234-5678'), '+821012345678');
  assert.equal(toE164KR('02-123-4567'), null);
});

test('isOlderThanYears', () => {
  const now = new Date('2026-12-05');
  assert.equal(isOlderThanYears('2021-01-01', 5, now), true);
  assert.equal(isOlderThanYears('2023-01-01', 5, now), false);
});

test('sanitizeRemitLink rejects non-https and unknown hosts', () => {
  assert.equal(sanitizeRemitLink('javascript:alert(1)', 'toss'), null);
  assert.equal(sanitizeRemitLink('http://toss.me/abc', 'toss'), null);
  assert.equal(sanitizeRemitLink('https://evil.example/toss.me', 'toss'), null);
  assert.equal(sanitizeRemitLink('https://toss.me/abc', 'toss'), 'https://toss.me/abc');
  assert.equal(sanitizeRemitLink('https://notqr.kakaopay.com.evil.io/x', 'kakaopay'), null);
});

test('describeHistoryForRecipient', () => {
  assert.equal(
    describeHistoryForRecipient(
      { direction: 'received', amount: 100000, gift_note: null, event_type: 'wedding', event_date: '2023-05-01' },
      '김민수',
    ),
    '2023년 김민수님 결혼식 때 10만 원 보내셨어요',
  );
});

test('describeHistoryForRecipient given', () => {
  assert.equal(
    describeHistoryForRecipient(
      { direction: 'given', amount: 50000, gift_note: null, event_type: 'first_birthday', event_date: '2021-03-01' },
      '김민수',
    ),
    '2021년 돌잔치 때 김민수님께 5만 원 받으셨어요',
  );
});

test('kstDateKey uses Korea time', async () => {
  const { kstDateKey } = await import('./format.ts');
  assert.equal(kstDateKey('2027-04-30T15:30:00Z'), '2027-05-01');
  assert.equal(kstDateKey('2027-04-30T14:59:00Z'), '2027-04-30');
});

test('readWonKorean: 한글 단위로 읽기', () => {
  assert.equal(readWonKorean(100000), '10만 원');
  assert.equal(readWonKorean(75000), '7만 5천 원');
  assert.equal(readWonKorean(1250000), '125만 원');
  assert.equal(readWonKorean(120000000), '1억 2,000만 원');
  assert.equal(readWonKorean(3500), '3,500원');
  assert.equal(readWonKorean(53500), '5만 3,500원');
});
