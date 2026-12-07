import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromLunar, lunarAnniversaryIn, toLunar } from './lunar.ts';
import { computeReminders } from './reminders.ts';

test('음력 변환: 알려진 날짜 (설날·추석·윤달)', () => {
  assert.deepEqual(toLunar('2026-02-17'), { year: 2026, month: 1, day: 1, leap: false }); // 2026 설날
  assert.equal(fromLunar({ year: 2026, month: 8, day: 15, leap: false }), '2026-09-25'); // 2026 추석
  assert.equal(fromLunar({ year: 2025, month: 8, day: 15, leap: false }), '2025-10-06'); // 2025 추석
  assert.deepEqual(toLunar('2025-07-25'), { year: 2025, month: 6, day: 1, leap: true }); // 2025 윤6월 1일
  assert.equal(toLunar('2051-01-01'), null); // 표 범위 밖
});

test('윤달 기일은 평달로, 없는 30일은 29일로', () => {
  assert.equal(lunarAnniversaryIn({ year: 2025, month: 6, day: 1, leap: true }, 2026), fromLunar({ year: 2026, month: 6, day: 1, leap: false }));
  // 30일이 없는 달을 찾아 29일로 가는지
  let checked = 0;
  for (let y = 2027; y <= 2035 && checked < 3; y++)
    for (let m = 1; m <= 12; m++)
      if (fromLunar({ year: y, month: m, day: 30, leap: false }) === null) {
        assert.equal(lunarAnniversaryIn({ year: 2000, month: m, day: 30, leap: false }, y), fromLunar({ year: y, month: m, day: 29, leap: false }));
        checked++;
      }
  assert.ok(checked > 0);
  assert.equal(lunarAnniversaryIn({ year: 2000, month: 1, day: 1, leap: false }, 2051), null);
});

test('매년 알림: 음력을 고르면 그해 음력 날짜로 울린다', () => {
  // 2025-10-06 = 음력 2025-08-15 → 1주기는 2026-09-25 (양력이면 2026-10-06)
  const t = { kind: 'item' as const, id: 'x', title: '할아버지', date: '2025-10-06', eventType: 'funeral' as const, mode: 'condolence' as const };
  const prefs = { dday: [], annual: [0] };
  const lunar = computeReminders([t], prefs, { 'item:x': { dday: null, annual: null, lunar: true } }, '2026-01-01', '2026-12-31');
  assert.deepEqual(lunar.map((r) => [r.onDate, r.years, r.label]), [['2026-09-25', 1, '할아버지 · 1주기 · 당일']]);
  const solar = computeReminders([t], prefs, {}, '2026-01-01', '2026-12-31');
  assert.deepEqual(solar.map((r) => r.onDate), ['2026-10-06']);
});

test('음력 정월 전 기일: 양력 해가 바뀌어도 한 해에 한 번', () => {
  // 2026-02-10 = 음력 2025-12-23. 1주기 = 음력 2026-12-23 → 양력 2027년 1~2월
  const l = toLunar('2026-02-10')!;
  assert.equal(l.year, 2025);
  const t = { kind: 'item' as const, id: 'y', title: 'A', date: '2026-02-10', eventType: 'funeral' as const, mode: 'condolence' as const };
  const r = computeReminders([t], { dday: [], annual: [0] }, { 'item:y': { dday: null, annual: null, lunar: true } }, '2026-01-01', '2028-12-31');
  assert.deepEqual(r.map((x) => [x.onDate, x.years]), [
    [fromLunar({ year: 2026, month: 12, day: 23, leap: false }), 1],
    [fromLunar({ year: 2027, month: 12, day: 23, leap: false }), 2],
  ]);
});
