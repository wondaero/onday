import { EVENT_TYPE_META, type EventMode, type EventType } from './events.ts';
import { lunarAnniversaryIn, toLunar } from './lunar.ts';

/**
 * 알림 계산 (앱 안 알림 목록과, 나중에 Worker 푸시가 같이 쓴다)
 *  - 일정 알림(D-day): 행사 날짜 기준 N일 전
 *  - 매년 알림: 해마다 같은 날(기일·결혼기념일 등) 기준 N일 전. 2월 29일은 평년에 2월 28일
 * 날짜는 모두 한국 날짜 문자열(YYYY-MM-DD). 매년 알림은 행사별로 음력을 고를 수 있다(lunar.ts, 2050년까지).
 */
export const REMINDER_OFFSETS = [30, 14, 7, 3, 1, 0] as const;
export type ReminderOffset = (typeof REMINDER_OFFSETS)[number];

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = { dday: [7, 1, 0], annual: [7, 0] };

export function offsetLabel(d: number): string {
  if (d === 0) return '당일';
  if (d === 30) return '한 달 전';
  if (d === 14) return '2주 전';
  if (d === 7) return '1주 전';
  if (d === 1) return '하루 전';
  return `${d}일 전`;
}

export interface ReminderPrefs {
  dday: number[];
  annual: number[];
}
/** null = 기본값 따름, [] = 이 행사는 끔 */
export interface ReminderOverride {
  dday: number[] | null;
  annual: number[] | null;
  /** 매년 알림을 음력 날짜로 (기일 등). dday·annual이 null이어도 이 값만 따로 둘 수 있다 */
  lunar?: boolean;
}

/** 알림 칸을 따로 정했는지 (음력만 고른 것은 '기본값 따름'으로 본다) */
export const hasCustomOffsets = (o: ReminderOverride | null | undefined) => !!o && (o.dday !== null || o.annual !== null);
export type ReminderTargetKind = 'event' | 'item';
export interface ReminderTarget {
  kind: ReminderTargetKind;
  id: string;
  title: string;
  date: string; // YYYY-MM-DD (KST)
  eventType: EventType | null;
  mode: EventMode;
  to?: string;
}
export interface Reminder {
  key: string;
  target: ReminderTarget;
  type: 'dday' | 'annual';
  fireDate: string;
  /** 행사 날 또는 그해 기념일 */
  onDate: string;
  offset: number;
  /** 매년 알림일 때 몇 해째 */
  years?: number;
  label: string;
}

export const targetKey = (t: { kind: ReminderTargetKind; id: string }) => `${t.kind}:${t.id}`;

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * 86_400_000);

function sameDayIn(date: string, year: number): string {
  const m = +date.slice(5, 7);
  let day = +date.slice(8, 10);
  if (m === 2 && day === 29) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (!leap) day = 28;
  }
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function anniversaryName(t: Pick<ReminderTarget, 'eventType'>, years: number): string {
  if (t.eventType === 'funeral') return `${years}주기`;
  if (t.eventType === 'wedding') return `결혼 ${years}주년`;
  return `${years}주년`;
}

export function effectiveOffsets(prefs: ReminderPrefs, o: ReminderOverride | undefined): ReminderPrefs {
  return { dday: o?.dday ?? prefs.dday, annual: o?.annual ?? prefs.annual };
}

/** from~to(포함) 사이에 울리는 알림. 날짜순 */
export function computeReminders(
  targets: ReminderTarget[],
  prefs: ReminderPrefs,
  overrides: Record<string, ReminderOverride>,
  from: string,
  to: string,
): Reminder[] {
  const out: Reminder[] = [];
  const inWindow = (d: string) => d >= from && d <= to;
  for (const t of targets) {
    const eff = effectiveOffsets(prefs, overrides[targetKey(t)]);
    for (const off of eff.dday) {
      const fire = addDays(t.date, -off);
      if (inWindow(fire)) {
        out.push({ key: `${targetKey(t)}:d:${off}`, target: t, type: 'dday', fireDate: fire, onDate: t.date, offset: off, label: `${t.title} · ${offsetLabel(off)}` });
      }
    }
    if (!eff.annual.length) continue;
    const lunar = overrides[targetKey(t)]?.lunar ? toLunar(t.date) : null;
    // 양력 해 y에 오는 기념일. 음력이면 음력 해로 세고(음력 정월 전후로 양력 해가 하나 밀릴 수 있어 범위를 1년 넓힌다)
    const startYear = (lunar?.year ?? +t.date.slice(0, 4)) + 1;
    const lastYear = +to.slice(0, 4) + 1; // 한 달 전 알림이 해를 넘길 수 있어서 +1
    for (let y = Math.max(startYear, +from.slice(0, 4) - (lunar ? 1 : 0)); y <= lastYear; y++) {
      const on = lunar ? lunarAnniversaryIn(lunar, y) : sameDayIn(t.date, y);
      if (!on) continue; // 음력 표 범위(2050년) 밖
      const years = y - (lunar?.year ?? +t.date.slice(0, 4));
      for (const off of eff.annual) {
        const fire = addDays(on, -off);
        if (inWindow(fire)) {
          out.push({
            key: `${targetKey(t)}:a:${y}:${off}`,
            target: t,
            type: 'annual',
            fireDate: fire,
            onDate: on,
            offset: off,
            years,
            label: `${t.title} · ${anniversaryName(t, years)} · ${offsetLabel(off)}`,
          });
        }
      }
    }
  }
  return out.sort((a, b) => a.fireDate.localeCompare(b.fireDate) || a.target.title.localeCompare(b.target.title));
}

/** 목록에 보여 줄 행사 종류 이름 (없으면 '경조사') */
export const reminderTypeLabel = (t: Pick<ReminderTarget, 'eventType'>) => (t.eventType ? EVENT_TYPE_META[t.eventType].label : '경조사');
