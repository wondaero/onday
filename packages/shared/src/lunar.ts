import KoreanLunarCalendar from 'korean-lunar-calendar';

/**
 * 음력 ↔ 양력 (한국천문연구원 기준 표를 담은 korean-lunar-calendar 사용)
 * 표 범위: 양력 1000-02-13 ~ 2050-12-31. 범위 밖이면 null.
 * 날짜는 YYYY-MM-DD 문자열.
 */
export interface LunarDate {
  year: number;
  month: number;
  day: number;
  /** 윤달 */
  leap: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toLunar(solar: string): LunarDate | null {
  const c = new KoreanLunarCalendar();
  if (!c.setSolarDate(+solar.slice(0, 4), +solar.slice(5, 7), +solar.slice(8, 10))) return null;
  const l = c.getLunarCalendar();
  return { year: l.year, month: l.month, day: l.day, leap: !!l.intercalation };
}

export function fromLunar(l: LunarDate): string | null {
  const c = new KoreanLunarCalendar();
  if (!c.setLunarDate(l.year, l.month, l.day, l.leap)) return null;
  const s = c.getSolarCalendar();
  return `${s.year}-${pad(s.month)}-${pad(s.day)}`;
}

/**
 * 음력 기념일이 그 음력 해에 오는 양력 날짜.
 *  - 윤달에 있었던 날은 평달(같은 달)로 지낸다 (윤달은 해마다 오지 않는다. 널리 쓰는 관례)
 *  - 30일인데 그해 그 달이 29일까지면 29일로 지낸다
 */
export function lunarAnniversaryIn(orig: LunarDate, lunarYear: number): string | null {
  const base = { year: lunarYear, month: orig.month, day: orig.day, leap: false };
  return fromLunar(base) ?? (orig.day === 30 ? fromLunar({ ...base, day: 29 }) : null);
}

export const lunarLabel = (l: LunarDate) => `음력 ${l.month}월${l.leap ? '(윤달)' : ''} ${l.day}일`;
