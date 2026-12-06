import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeReminders, type ReminderTarget } from './reminders.ts';

const funeral: ReminderTarget = { kind: 'item', id: 'f', title: '故 김영수님', date: '2024-03-10', eventType: 'funeral', mode: 'condolence' };
const wedding: ReminderTarget = { kind: 'event', id: 'w', title: '우리 결혼식', date: '2027-05-01', eventType: 'wedding', mode: 'celebration' };

test('D-day 알림: 고른 날짜만, 기간 안에서', () => {
  const r = computeReminders([wedding], { dday: [30, 7, 0], annual: [] }, {}, '2027-04-01', '2027-04-30');
  assert.deepEqual(r.map((x) => [x.fireDate, x.offset]), [['2027-04-01', 30], ['2027-04-24', 7]]);
  assert.equal(r[1]!.label, '우리 결혼식 · 1주 전');
});

test('매년 알림: 기일 N주기, 해마다', () => {
  const r = computeReminders([funeral], { dday: [7], annual: [7, 0] }, {}, '2026-01-01', '2027-12-31');
  assert.deepEqual(r.map((x) => [x.fireDate, x.years]), [['2026-03-03', 2], ['2026-03-10', 2], ['2027-03-03', 3], ['2027-03-10', 3]]);
  assert.equal(r[1]!.label, '故 김영수님 · 2주기 · 당일');
});

test('행사별 설정이 기본값을 덮고, 빈 배열이면 끔', () => {
  const ov = { 'item:f': { dday: null, annual: [] }, 'event:w': { dday: [1], annual: null } };
  const r = computeReminders([funeral, wedding], { dday: [7], annual: [0] }, ov, '2027-01-01', '2027-12-31');
  assert.deepEqual(r.map((x) => x.key), ['event:w:d:1']);
});

test('2월 29일 기념일은 평년에 2월 28일, 한 달 전 알림은 해를 넘겨도 잡힘', () => {
  const leap: ReminderTarget = { ...wedding, id: 'l', date: '2024-02-29' };
  const r = computeReminders([leap], { dday: [], annual: [0] }, {}, '2025-01-01', '2025-12-31');
  assert.equal(r[0]!.fireDate, '2025-02-28');
  const ny: ReminderTarget = { ...wedding, id: 'n', date: '2020-01-10' };
  const r2 = computeReminders([ny], { dday: [], annual: [30] }, {}, '2026-12-01', '2026-12-31');
  assert.deepEqual(r2.map((x) => [x.fireDate, x.onDate]), [['2026-12-11', '2027-01-10']]);
});
