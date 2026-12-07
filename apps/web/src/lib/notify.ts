import type { HistoryLine, LedgerEntry } from '@onday/shared';
import { demoStore, fetchPeople, type PersonRow } from './people';
import { requireSupabase, supabase } from './supabase';

/**
 * 알릴 분 고르기 (관계별 묶음).
 * 장부 전체를 받지 않는다: 그룹 이름·인원 → 펼친 그룹만 100명씩 → 보낼 때 서버가 최종 명단을 확정.
 * 그룹 키 '' = 관계 없음 (맨 아래).
 */
export const NOTIFY_PAGE = 100;

export interface NotifyGroup {
  key: string;
  label: string;
  /** 알림 받을 수 있는 분 (알림 제외 빼고) */
  n: number;
}
export const groupKey = (g: string | null | undefined) => g ?? '';

/** 그룹 이름·인원 (알림 제외를 뺀 수). 관계 없음은 맨 아래 */
export async function fetchNotifyGroups(): Promise<{ groups: NotifyGroup[]; excluded: number }> {
  if (!supabase) {
    const m = new Map<string, number>();
    let excluded = 0;
    for (const c of demoStore().contacts) {
      if (c.notify_excluded) {
        excluded++;
        continue;
      }
      m.set(groupKey(c.group_label), (m.get(groupKey(c.group_label)) ?? 0) + 1);
    }
    return { groups: sortGroups([...m].map(([key, n]) => ({ key, label: key || '관계 없음', n }))), excluded };
  }
  const { data, error } = await requireSupabase().rpc('my_people_counts');
  if (error) throw error;
  const rows = (data ?? []) as Array<{ group_label: string | null; n: number; excluded_n: number }>;
  return {
    groups: sortGroups(rows.map((r) => ({ key: groupKey(r.group_label), label: r.group_label ?? '관계 없음', n: r.n - r.excluded_n })).filter((g) => g.n > 0)),
    excluded: rows.reduce((t, r) => t + r.excluded_n, 0),
  };
}
const sortGroups = (gs: NotifyGroup[]) => gs.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label, 'ko')));

/** 펼친 그룹의 분들 (내가 마음을 보냈던 분 먼저) */
export const fetchGroupPeople = (key: string, from: number) => fetchPeople({ group: key, filter: 'notify', order: 'given' }, from, NOTIFY_PAGE);
/** 이름·관계 찾기 */
export const searchNotifyPeople = (q: string, from: number) => fetchPeople({ q, filter: 'notify', order: 'given' }, from, NOTIFY_PAGE);

/**
 * 고른 상태: (그룹 전체 - 뺀 분) + 따로 고른 분.
 * include는 고르지 않은 그룹의 분만, exclude는 고른 그룹의 분만 담는다 (그래야 인원을 더하고 빼서 셀 수 있다).
 * 값은 그분의 그룹 키.
 */
export interface Selection {
  groups: Set<string>;
  include: Map<string, string>;
  exclude: Map<string, string>;
}
export const emptySelection = (): Selection => ({ groups: new Set(), include: new Map(), exclude: new Map() });

export function isPicked(sel: Selection, id: string, gk: string) {
  return sel.groups.has(gk) ? !sel.exclude.has(id) : sel.include.has(id);
}
export function togglePerson(sel: Selection, id: string, gk: string): Selection {
  const include = new Map(sel.include);
  const exclude = new Map(sel.exclude);
  if (sel.groups.has(gk)) {
    if (exclude.has(id)) exclude.delete(id);
    else exclude.set(id, gk);
  } else if (include.has(id)) include.delete(id);
  else include.set(id, gk);
  return { groups: sel.groups, include, exclude };
}
export function setGroup(sel: Selection, gk: string, on: boolean): Selection {
  const groups = new Set(sel.groups);
  const drop = (m: Map<string, string>) => new Map([...m].filter(([, g]) => g !== gk));
  if (on) groups.add(gk);
  else groups.delete(gk);
  // 그룹을 켜거나 끄면 그 그룹 안의 개별 선택·빼기는 없앤다
  return { groups, include: drop(sel.include), exclude: drop(sel.exclude) };
}
/** 그룹 안에서 고른 인원 */
export function groupPicked(sel: Selection, g: NotifyGroup) {
  if (sel.groups.has(g.key)) return g.n - [...sel.exclude.values()].filter((k) => k === g.key).length;
  return [...sel.include.values()].filter((k) => k === g.key).length;
}
export function pickedCount(sel: Selection, groups: NotifyGroup[]) {
  return groups.reduce((t, g) => t + groupPicked(sel, g), 0);
}

/** 받는 분 (보낼 때 서버가 확정) */
export interface Recipient {
  id: string;
  name: string;
  group_label: string | null;
  phone: string | null;
  profile_id: string | null;
  history: HistoryLine[];
}

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at.slice(0, 10);

export async function resolveRecipients(sel: Selection): Promise<Recipient[]> {
  if (!supabase) {
    const s = demoStore();
    const byContact = new Map<string, LedgerEntry[]>();
    for (const e of s.entries) if (e.contact_id) byContact.set(e.contact_id, [...(byContact.get(e.contact_id) ?? []), e]);
    return s.contacts
      .filter((c) => !c.notify_excluded && isPicked(sel, c.id, groupKey(c.group_label)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
      .map((c, i) => {
        const xs = (byContact.get(c.id) ?? []).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
        return {
          id: c.id, name: c.name, group_label: c.group_label,
          phone: xs.find((e) => e.counterpart_phone)?.counterpart_phone ?? null,
          // 예시: 두 분 중 한 분은 연동된 회원으로 보여 준다
          profile_id: xs.find((e) => e.counterpart_profile_id)?.counterpart_profile_id ?? (i % 2 === 0 ? `demo-p-${c.id}` : null),
          history: xs.slice(0, 3).map((e) => ({ direction: e.direction, amount: e.amount, gift_note: e.gift_note, event_type: e.event_type, event_date: e.event_date, date_precision: e.date_precision })),
        };
      });
  }
  // 한 번에 최대 1000명(서버 한도)이라 이어서 받는다
  const out: Recipient[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await requireSupabase().rpc('notify_recipients', {
      p_groups: [...sel.groups],
      p_include: [...sel.include.keys()],
      p_exclude: [...sel.exclude.keys()],
      p_offset: from,
      p_limit: 1000,
    });
    if (error) throw error;
    const rows = (data ?? []) as Array<Recipient & { total: number }>;
    out.push(...rows.map(({ total: _t, ...r }) => r));
    if (rows.length < 1000) break;
  }
  return out;
}

/** 지난번 보낸 명단(조의): 가장 최근에 알림을 보낸 다른 행사의 받는 분을 지인으로 */
export async function prevNotifySelection(eventId: string): Promise<Selection | null> {
  if (!supabase) return null;
  const sb = requireSupabase();
  const last = await sb.from('notifications_sent').select('event_id').neq('event_id', eventId).order('sent_at', { ascending: false }).limit(1).maybeSingle();
  if (last.error) throw last.error;
  if (!last.data) return null;
  const { data, error } = await sb.rpc('prev_notify_contacts', { p_event: (last.data as { event_id: string }).event_id });
  if (error) throw error;
  const rows = (data ?? []) as Array<{ id: string; group_label: string | null }>;
  return { groups: new Set(), include: new Map(rows.map((r) => [r.id, groupKey(r.group_label)])), exclude: new Map() };
}

export type { PersonRow };
