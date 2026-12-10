import {
  DEFAULT_REMINDER_PREFS,
  addDays,
  kstDateKey,
  targetKey,
  type CalendarItem,
  type EventMode,
  type EventType,
  type ReminderOverride,
  type ReminderPrefs,
  type ReminderTarget,
} from '@onday/shared';
import { requireSupabase, supabase } from './supabase';
import { fetchAllPages } from './ledgerAll';

export interface ReminderData {
  targets: ReminderTarget[];
  prefs: ReminderPrefs;
  overrides: Record<string, ReminderOverride>;
}

/* ── 미리보기: 화면 안에서만 바뀌는 설정 (새로 고치면 처음으로) ── */
let demoPrefs: ReminderPrefs = { ...DEFAULT_REMINDER_PREFS };
const demoOverrides: Record<string, ReminderOverride> = {};

function demoTargets(): ReminderTarget[] {
  const today = kstDateKey(new Date());
  const yearsAgo = (d: string, n: number) => `${+d.slice(0, 4) - n}${d.slice(4)}`;
  return [
    { kind: 'item', id: 'd1', title: '박지훈님 결혼식', date: addDays(today, 7), eventType: 'wedding', mode: 'celebration', to: '/host/calendar/d1' },
    { kind: 'item', id: 'd4', title: '회사 동기 개업', date: addDays(today, 14), eventType: 'opening', mode: 'celebration' },
    { kind: 'item', id: 'f6', title: '최수진님 결혼식', date: addDays(today, -1), eventType: 'wedding', mode: 'celebration' },
    { kind: 'item', id: 'f2', title: '이영희님 부친상', date: addDays(today, -3), eventType: 'funeral', mode: 'condolence', to: '/e/demo-funeral' },
    { kind: 'item', id: 'd5', title: '할아버지 (故 김영수님)', date: yearsAgo(addDays(today, 7), 3), eventType: 'funeral', mode: 'condolence' },
    { kind: 'event', id: 'demo', title: '김민수 ♥ 이지은 결혼식', date: '2027-05-01', eventType: 'wedding', mode: 'celebration', to: '/host/events/demo' },
    { kind: 'event', id: 'demo-old', title: '부모님 결혼식', date: yearsAgo(addDays(today, 30), 35), eventType: 'wedding', mode: 'celebration' },
  ];
}

export async function loadReminderData(): Promise<ReminderData> {
  if (!supabase) return { targets: demoTargets(), prefs: demoPrefs, overrides: { ...demoOverrides } };
  const sb = supabase;
  // 한 요청은 최대 1000행이라 넘으면 조용히 잘린다 → 1000건씩 나눠 받는다. 실패하면 예전처럼 빈 목록.
  // 나눠 받을 때 순서가 흔들리지 않게 키 열로 정렬한다 (reminder_overrides는 id 열이 없다).
  const all = <T,>(table: string, cols: string, keys: string[] = ['id']) =>
    fetchAllPages<T>((from, to) => {
      let q = sb.from(table).select(cols);
      for (const k of keys) q = q.order(k);
      return q.range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: unknown }>;
    }).catch(() => [] as T[]);
  const [evRows, itemRows, prefs, ovRows] = await Promise.all([
    all<{ id: string; title: string; type: EventType; mode: EventMode; starts_at: string }>('events', 'id, title, type, mode, starts_at'),
    all<CalendarItem>('calendar_items', 'id, title, starts_at, event_type, mode'),
    sb.from('reminder_prefs').select('dday_offsets, annual_offsets').maybeSingle(),
    all<{ target_kind: 'event' | 'item'; target_id: string; dday_offsets: number[] | null; annual_offsets: number[] | null; lunar: boolean }>(
      'reminder_overrides',
      'target_kind, target_id, dday_offsets, annual_offsets, lunar',
      ['target_kind', 'target_id'],
    ),
  ]);
  const targets: ReminderTarget[] = [
    ...evRows.map((e) => ({
      kind: 'event' as const,
      id: e.id,
      title: e.title,
      date: kstDateKey(e.starts_at),
      eventType: e.type,
      mode: e.mode,
      to: `/host/events/${e.id}`,
    })),
    ...itemRows.map((c) => ({
      kind: 'item' as const,
      id: c.id,
      title: c.title,
      date: kstDateKey(c.starts_at),
      eventType: c.event_type,
      mode: c.mode,
      to: `/host/calendar/${c.id}`,
    })),
  ];
  const overrides: Record<string, ReminderOverride> = {};
  for (const o of ovRows) {
    overrides[`${o.target_kind}:${o.target_id}`] = { dday: o.dday_offsets, annual: o.annual_offsets, lunar: o.lunar };
  }
  return {
    targets,
    prefs: prefs.data ? { dday: prefs.data.dday_offsets as number[], annual: prefs.data.annual_offsets as number[] } : { ...DEFAULT_REMINDER_PREFS },
    overrides,
  };
}

export async function savePrefs(p: ReminderPrefs): Promise<boolean> {
  if (!supabase) {
    demoPrefs = p;
    return true;
  }
  const sb = requireSupabase();
  const uid = (await sb.auth.getUser()).data.user?.id;
  if (!uid) return false;
  const { error } = await sb
    .from('reminder_prefs')
    .upsert({ user_id: uid, dday_offsets: p.dday, annual_offsets: p.annual, updated_at: new Date().toISOString() });
  return !error;
}

/** o가 null이면(또는 칸이 모두 기본값이고 음력도 아니면) 따로 설정을 지워 기본값을 따르게 한다 */
export async function saveOverride(t: Pick<ReminderTarget, 'kind' | 'id'>, o: ReminderOverride | null): Promise<boolean> {
  const key = targetKey(t);
  if (o && o.dday === null && o.annual === null && !o.lunar) o = null;
  if (!supabase) {
    if (o) demoOverrides[key] = o;
    else delete demoOverrides[key];
    return true;
  }
  const sb = requireSupabase();
  const uid = (await sb.auth.getUser()).data.user?.id;
  if (!uid) return false;
  if (!o) {
    const { error } = await sb.from('reminder_overrides').delete().match({ owner_id: uid, target_kind: t.kind, target_id: t.id });
    return !error;
  }
  const { error } = await sb.from('reminder_overrides').upsert({
    owner_id: uid,
    target_kind: t.kind,
    target_id: t.id,
    dday_offsets: o.dday,
    annual_offsets: o.annual,
    lunar: !!o.lunar,
    updated_at: new Date().toISOString(),
  });
  return !error;
}

/** 모든 행사 기본값 (1행) */
export async function loadPrefs(): Promise<ReminderPrefs> {
  if (!supabase) return demoPrefs;
  const { data } = await supabase.from('reminder_prefs').select('dday_offsets, annual_offsets').maybeSingle();
  return data ? { dday: data.dday_offsets as number[], annual: data.annual_offsets as number[] } : { ...DEFAULT_REMINDER_PREFS };
}

/** 행사 하나의 알림 설정: 기본값 + 이 행사 따로 설정 (작은 요청 2건) */
export async function loadTargetReminder(t: Pick<ReminderTarget, 'kind' | 'id'>): Promise<{ prefs: ReminderPrefs; override: ReminderOverride | null }> {
  if (!supabase) return { prefs: demoPrefs, override: demoOverrides[targetKey(t)] ?? null };
  const [prefs, ov] = await Promise.all([
    supabase.from('reminder_prefs').select('dday_offsets, annual_offsets').maybeSingle(),
    supabase.from('reminder_overrides').select('dday_offsets, annual_offsets, lunar').match({ target_kind: t.kind, target_id: t.id }).maybeSingle(),
  ]);
  return {
    prefs: prefs.data ? { dday: prefs.data.dday_offsets as number[], annual: prefs.data.annual_offsets as number[] } : { ...DEFAULT_REMINDER_PREFS },
    override: ov.data
      ? { dday: ov.data.dday_offsets as number[] | null, annual: ov.data.annual_offsets as number[] | null, lunar: !!ov.data.lunar }
      : null,
  };
}
