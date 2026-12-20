import { formatWonShort, kstDateKey, type CalendarItem, type Contact, type ContactMerge, type EventType, type HistoryLine, type LedgerEntry } from '@onday/shared';
import { DEMO_LEDGER } from './demo';
import { LOCAL } from './mode';
import { LOCAL_OWNER, localDb, newLocalId, nowIso, saveLocal } from './local';
import { requireSupabase, supabase } from './supabase';

/** 지인 한 분 + 주고받은 요약 (서버 my_people 한 줄과 같은 모양) */
export interface PersonRow {
  id: string;
  name: string;
  group_label: string | null;
  notify_excluded: boolean;
  phone: string | null;
  profile_id: string | null;
  given_count: number;
  given_sum: number;
  received_count: number;
  received_sum: number;
  last_date: string | null;
  last_given_date: string | null;
  last_direction: 'given' | 'received' | null;
  last_amount: number | null;
  last_gift_note: string | null;
  last_event_date: string | null;
  last_event_type: EventType | null;
  /** 번호는 같은데 이름이 달라 따로 둔 지인: 같은 번호인 지인 (확인 필요) */
  same_phone_as: string | null;
  same_phone_name: string | null;
}

export type PeopleFilter = 'all' | 'excluded' | 'notify' | 'recent5';
export interface PeopleQuery {
  q?: string;
  /** null = 전체, '' = 관계 없는 분만 */
  group?: string | null;
  filter?: PeopleFilter;
  order?: 'name' | 'given';
}
export const PEOPLE_PAGE = 30;

/* ── 예시(미리보기): 화면 안에서만 바뀌는 지인·장부. 새로 고치면 처음으로 ── */
interface Store {
  entries: LedgerEntry[];
  contacts: Contact[];
  merges: ContactMerge[];
}
let demo: Store | null = null;
/**
 * 예시 장부를 사람 단위로 묶어 지인으로 (지인 탭·지인 찾기·기록 화면이 같이 쓴다).
 * 서버 ledger_set_contact와 같은 규칙: 번호·이름이 같으면 같은 사람, 번호만 같으면 따로 + '같은 번호' 표시, 번호 없으면 따로.
 */
export function demoStore(): Store {
  if (LOCAL) return localStore;
  if (demo) return demo;
  const contacts: Contact[] = [];
  const byKey = new Map<string, string>();
  const firstOfPhone = new Map<string, string>();
  const entries = DEMO_LEDGER.map((e) => {
    const phone = e.counterpart_phone;
    const key = phone ? `t:${phone}|${e.counterpart_name}` : `e:${e.id}`;
    let id = byKey.get(key);
    if (!id) {
      id = `demo-c${contacts.length}`;
      contacts.push({
        id, owner_id: 'demo-owner', name: e.counterpart_name, group_label: e.group_label, notify_excluded: false,
        same_phone_as: (phone && firstOfPhone.get(phone)) || null, created_at: '', updated_at: '',
      });
      byKey.set(key, id);
      if (phone && !firstOfPhone.has(phone)) firstOfPhone.set(phone, id);
    }
    return { ...e, contact_id: id };
  });
  demo = { contacts, entries, merges: [] };
  return demo;
}

/**
 * 로그인 없이 이용: 기기 저장소를 그대로 쓴다. 예시용 고치기 코드가 배열을 새로 넣으면(set) 기기에 저장한다.
 * entries는 다른 화면(DEMO_LEDGER)과 같은 배열이라 바꾸지 않고 내용만 갈아 끼운다.
 */
const localStore: Store = {
  get entries() {
    return localDb.ledger;
  },
  set entries(v: LedgerEntry[]) {
    localDb.ledger.splice(0, localDb.ledger.length, ...v);
    saveLocal();
  },
  get contacts() {
    return localDb.contacts;
  },
  set contacts(v: Contact[]) {
    localDb.contacts.splice(0, localDb.contacts.length, ...v);
    saveLocal();
  },
  get merges() {
    return localDb.merges;
  },
  set merges(v: ContactMerge[]) {
    localDb.merges.splice(0, localDb.merges.length, ...v);
    saveLocal();
  },
};

function newLocalContact(name: string, group: string | null, samePhoneAs: string | null = null): Contact {
  const c: Contact = {
    id: newLocalId(), owner_id: LOCAL_OWNER, name: name.slice(0, 40), group_label: group?.slice(0, 20) || null,
    notify_excluded: false, same_phone_as: samePhoneAs, created_at: nowIso(), updated_at: nowIso(),
  };
  localDb.contacts.push(c);
  return c;
}

/**
 * 기기 저장: 기록 하나 넣기·고치기. 서버 ledger_set_contact와 같은 규칙으로 지인을 정한다.
 * - 고른 지인(contact_id)이 있으면 그분
 * - 번호가 있으면: 같은 번호·같은 이름의 지인 → 그분 / 이름이 다르면 새 지인 + '같은 번호' 표시
 * - 번호가 없으면 새 지인 (번호 없는 동명이인은 묶지 않는다)
 * 반환: 저장된 기록 (용량이 넘쳐 저장하지 못하면 null)
 */
export function saveLocalEntry(
  row: Partial<LedgerEntry> & Pick<LedgerEntry, 'direction' | 'counterpart_name'>,
  opts: { entryId?: string; newContact?: boolean; merge?: { name: string; group: string | null; note: string | null } | null; defer?: boolean } = {},
): LedgerEntry | null {
  const phone = row.counterpart_phone ?? null;
  const old = opts.entryId ? localDb.ledger.find((e) => e.id === opts.entryId) : undefined;
  let contactId = row.contact_id ?? (opts.newContact ? newLocalContact(row.counterpart_name, row.group_label ?? null).id : null) ?? old?.contact_id ?? null;
  if (!contactId) {
    const samePhone = phone ? localDb.ledger.filter((e) => e.counterpart_phone === phone && e.contact_id) : [];
    const sameName = samePhone.find((e) => e.counterpart_name.trim() === row.counterpart_name.trim());
    contactId = sameName?.contact_id ?? newLocalContact(row.counterpart_name, row.group_label ?? null, samePhone[0]?.contact_id ?? null).id;
  }
  const base: LedgerEntry = old ?? {
    id: newLocalId(), owner_id: LOCAL_OWNER, counterpart_name: '', counterpart_phone: null, counterpart_profile_id: null, direction: 'given', amount: null,
    gift_note: null, event_type: null, event_date: null, date_precision: 'day', needs_check: false, memo: null, contribution_id: null, group_label: null,
    method: null, method_note: null, contact_id: null, event_id: null, thanked_at: null, created_at: nowIso(),
  };
  const next: LedgerEntry = { ...base, ...row, contact_id: contactId };
  if (old) Object.assign(old, next);
  else localDb.ledger.push(next);
  // 같은 분의 번호 없는 기록에 번호 채우기 (서버 fillPhone과 같음)
  if (phone) for (const e of localDb.ledger) if (e.contact_id === contactId && !e.counterpart_phone) e.counterpart_phone = phone;
  if (opts.merge) {
    localDb.merges.unshift({ id: newLocalId(), contact_id: contactId, merged_name: opts.merge.name.slice(0, 40), merged_group: opts.merge.group, note: opts.merge.note, created_at: nowIso() });
  }
  // 여러 건을 한 번에 넣을 때(엑셀)는 마지막에 한 번만 저장한다
  if (opts.defer) return next;
  return saveLocal() ? next : null;
}

/** 기기 저장: 기록 지우기 (그 기록에 이어진 일정의 연결도 끊는다) */
export function removeLocalEntry(id: string) {
  const i = localDb.ledger.findIndex((e) => e.id === id);
  if (i >= 0) localDb.ledger.splice(i, 1);
  for (const it of localDb.items) if (it.ledger_entry_id === id) it.ledger_entry_id = null;
  saveLocal();
}

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at.slice(0, 10);
const fiveYearsAgo = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 5);
  return d.toISOString().slice(0, 10);
};

/** 예시용: 서버 my_people과 같은 계산 */
function demoRows(): PersonRow[] {
  const s = demoStore();
  const nameOf = new Map(s.contacts.map((c) => [c.id, c.name]));
  const byContact = new Map<string, LedgerEntry[]>();
  for (const e of s.entries) if (e.contact_id) byContact.set(e.contact_id, [...(byContact.get(e.contact_id) ?? []), e]);
  return s.contacts.map((c) => {
    const xs = (byContact.get(c.id) ?? []).sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || b.created_at.localeCompare(a.created_at));
    const g = xs.filter((e) => e.direction === 'given');
    const r = xs.filter((e) => e.direction === 'received');
    const last = xs[0];
    return {
      id: c.id, name: c.name, group_label: c.group_label, notify_excluded: c.notify_excluded,
      phone: xs.find((e) => e.counterpart_phone)?.counterpart_phone ?? null,
      profile_id: xs.find((e) => e.counterpart_profile_id)?.counterpart_profile_id ?? null,
      given_count: g.length, given_sum: g.reduce((t, e) => t + (e.amount ?? 0), 0),
      received_count: r.length, received_sum: r.reduce((t, e) => t + (e.amount ?? 0), 0),
      last_date: last ? dateOf(last) : null, last_given_date: g[0] ? dateOf(g[0]) : null,
      last_direction: last?.direction ?? null, last_amount: last?.amount ?? null, last_gift_note: last?.gift_note ?? null, last_event_date: last?.event_date ?? null, last_event_type: last?.event_type ?? null,
      same_phone_as: c.same_phone_as ?? null, same_phone_name: (c.same_phone_as && nameOf.get(c.same_phone_as)) || null,
    };
  });
}

/** 한 쪽(30명). 서버에서 검색·거르기·정렬·요약까지 해서 받는다 (장부 전체를 받지 않는다) */
export async function fetchPeople(query: PeopleQuery, from: number, pageSize = PEOPLE_PAGE): Promise<PersonRow[]> {
  const q = query.q?.trim() || null;
  const filter = query.filter ?? 'all';
  const order = query.order ?? 'name';
  if (!supabase) {
    const old = fiveYearsAgo();
    const rows = demoRows()
      .filter((p) => !q || `${p.name} ${p.group_label ?? ''}`.includes(q))
      .filter((p) => (query.group == null ? true : query.group === '' ? !p.group_label : p.group_label === query.group)) // '' = 관계 없음
      .filter((p) => (filter === 'excluded' ? p.notify_excluded : filter === 'notify' ? !p.notify_excluded : filter === 'recent5' ? !p.notify_excluded && !!p.last_date && p.last_date >= old : true))
      .sort((a, b) =>
        order === 'given'
          ? Number(!a.last_given_date) - Number(!b.last_given_date) || (b.last_given_date ?? '').localeCompare(a.last_given_date ?? '') || (b.last_date ?? '').localeCompare(a.last_date ?? '') || a.name.localeCompare(b.name, 'ko')
          : a.name.localeCompare(b.name, 'ko'),
      );
    return rows.slice(from, from + pageSize);
  }
  const { data, error } = await requireSupabase().rpc('my_people', {
    p_q: q, p_group: query.group ?? null, p_filter: filter, p_order: order, p_offset: from, p_limit: pageSize,
  });
  if (error) throw error;
  return (data ?? []) as PersonRow[];
}

/** 거르기 셀렉트 숫자: 전체·관계별·알림 제외 */
export interface PeopleCounts {
  total: number;
  excluded: number;
  groups: Array<{ group: string; n: number }>;
}
export async function fetchPeopleCounts(): Promise<PeopleCounts> {
  let rows: Array<{ group_label: string | null; n: number; excluded_n: number }>;
  if (!supabase) {
    const m = new Map<string | null, { n: number; excluded_n: number }>();
    for (const c of demoStore().contacts) {
      const v = m.get(c.group_label) ?? { n: 0, excluded_n: 0 };
      v.n++;
      if (c.notify_excluded) v.excluded_n++;
      m.set(c.group_label, v);
    }
    rows = [...m].map(([group_label, v]) => ({ group_label, ...v }));
  } else {
    const { data, error } = await requireSupabase().rpc('my_people_counts');
    if (error) throw error;
    rows = (data ?? []) as typeof rows;
  }
  return {
    total: rows.reduce((t, r) => t + r.n, 0),
    excluded: rows.reduce((t, r) => t + r.excluded_n, 0),
    groups: rows
      .filter((r): r is { group_label: string; n: number; excluded_n: number } => !!r.group_label)
      .map((r) => ({ group: r.group_label, n: r.n }))
      .sort((a, b) => a.group.localeCompare(b.group, 'ko')),
  };
}

/** 한 분의 기록 (상세 시트). 최근 것부터 최대 PERSON_ENTRIES건 */
export const PERSON_ENTRIES = 200;
export async function fetchPersonEntries(contactId: string): Promise<LedgerEntry[]> {
  if (!supabase)
    return demoStore()
      .entries.filter((e) => e.contact_id === contactId)
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const { data, error } = await requireSupabase()
    .from('ledger_entries')
    .select('*')
    .eq('contact_id', contactId)
    .order('event_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(PERSON_ENTRIES);
  if (error) throw error;
  return data as LedgerEntry[];
}

/** '냄 2번 · 15만 원 / 받음 1번 · 5만 원' (금액을 모르는 기록은 횟수에만 센다) */
export function personRowSummary(p: Pick<PersonRow, 'given_count' | 'given_sum' | 'received_count' | 'received_sum'>): string {
  const part = (n: number, won: number, label: string) => (n ? `${label} ${n}번${won ? ` · ${formatWonShort(won)}` : ''}` : null);
  return [part(p.given_count, p.given_sum, '보냄'), part(p.received_count, p.received_sum, '받음')].filter(Boolean).join(' / ') || '기록 없음';
}

/* ── 고치기 (서버면 저장, 예시면 화면 안에서만) ── */
export async function updatePerson(id: string, patch: Partial<Pick<Contact, 'name' | 'group_label' | 'notify_excluded' | 'same_phone_as'>>) {
  if (!supabase) {
    const s = demoStore();
    s.contacts = s.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c));
    return;
  }
  const { error } = await requireSupabase().from('contacts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

/** 합치기 메모 기본 문구 (지우거나 고쳐도 된다) */
export const MERGE_NOTE_SAME_PHONE = '번호가 같아 합침';
export const MERGE_NOTE_MAX = 200;

/** 같은 분으로 합치기: other의 기록을 keep으로 옮기고, 누구를 언제 왜 합쳤는지(note) 남긴다 */
export async function mergePeople(keep: string, other: string, note?: string) {
  const memo = note?.trim().slice(0, MERGE_NOTE_MAX) || null;
  if (!supabase) {
    const s = demoStore();
    const o = s.contacts.find((c) => c.id === other);
    if (!o) return;
    s.entries = s.entries.map((e) => (e.contact_id === other ? { ...e, contact_id: keep } : e));
    s.merges = [
      { id: `demo-m${s.merges.length}`, contact_id: keep, merged_name: o.name, merged_group: o.group_label, note: memo, created_at: new Date().toISOString() },
      ...s.merges.map((m) => (m.contact_id === other ? { ...m, contact_id: keep } : m)),
    ];
    s.contacts = s.contacts
      .filter((c) => c.id !== other)
      .map((c) =>
        c.id === keep
          ? { ...c, notify_excluded: c.notify_excluded || o.notify_excluded, group_label: c.group_label ?? o.group_label, same_phone_as: c.same_phone_as === other ? null : c.same_phone_as }
          : c.same_phone_as === other ? { ...c, same_phone_as: keep } : c,
      );
    return;
  }
  const { error } = await requireSupabase().rpc('merge_contacts', { p_keep: keep, p_others: [other], p_note: memo });
  if (error) throw error;
}

/** 합친 기록 (상세 시트) */
export async function fetchMerges(contactId: string): Promise<ContactMerge[]> {
  if (!supabase) return demoStore().merges.filter((m) => m.contact_id === contactId);
  const { data, error } = await requireSupabase()
    .from('contact_merges')
    .select('id, contact_id, merged_name, merged_group, note, created_at')
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data as ContactMerge[];
}

export async function removePerson(id: string, withEntries: boolean) {
  if (!supabase) {
    const s = demoStore();
    s.contacts = s.contacts.filter((c) => c.id !== id);
    s.entries = withEntries ? s.entries.filter((e) => e.contact_id !== id) : s.entries.map((e) => (e.contact_id === id ? { ...e, contact_id: null } : e));
    return;
  }
  const { error } = await requireSupabase().rpc('delete_contact', { p_id: id, p_with_entries: withEntries });
  if (error) throw error;
}

/* ── 기록 적기: 장부 전체를 받지 않고 서버에 묻는다 ── */

/** 기록 적기에서 고른(또는 번호가 같은) 지인 */
export interface PickedPerson {
  id: string;
  name: string;
  group: string | null;
  phone: string | null;
  profileId: string | null;
  /** 주고받은 기록 수 */
  count: number;
  last: HistoryLine | null;
}
export function toPicked(p: PersonRow): PickedPerson {
  return {
    id: p.id, name: p.name, group: p.group_label, phone: p.phone, profileId: p.profile_id,
    count: p.given_count + p.received_count,
    last: p.last_direction ? { direction: p.last_direction, amount: p.last_amount, gift_note: p.last_gift_note, event_type: p.last_event_type, event_date: p.last_event_date } : null,
  };
}

/** 이름 찾기 (고르기 목록·같은 이름 확인) */
export async function searchPeople(q: string, limit = 30): Promise<PickedPerson[]> {
  return (await fetchPeople({ q }, 0, limit)).map(toPicked);
}

/** 지인 한 분 (일정에서 연 마음 적기: 일정에 이어진 지인을 미리 고른다) */
export async function fetchPickedPerson(id: string): Promise<PickedPerson | null> {
  if (!supabase) {
    const r = demoRows().find((p) => p.id === id);
    return r ? toPicked(r) : null;
  }
  const sb = requireSupabase();
  const [c, last, n] = await Promise.all([
    sb.from('contacts').select('id, name, group_label').eq('id', id).maybeSingle(),
    sb.from('ledger_entries').select('counterpart_phone, counterpart_profile_id').eq('contact_id', id).order('created_at', { ascending: false }).limit(20),
    sb.from('ledger_entries').select('id', { count: 'exact', head: true }).eq('contact_id', id),
  ]);
  if (c.error) throw c.error;
  if (!c.data) return null;
  const xs = (last.data ?? []) as Array<{ counterpart_phone: string | null; counterpart_profile_id: string | null }>;
  const k = c.data as { id: string; name: string; group_label: string | null };
  return {
    id: k.id, name: k.name, group: k.group_label,
    phone: xs.find((x) => x.counterpart_phone)?.counterpart_phone ?? null,
    profileId: xs.find((x) => x.counterpart_profile_id)?.counterpart_profile_id ?? null,
    count: n.count ?? 0, last: null,
  };
}

/** 이 번호로 적힌 지인 (같은 번호 확인). excludeId: 고치는 기록의 지인은 빼고 */
export async function findPersonByPhone(phone: string, excludeId: string | null): Promise<PickedPerson | null> {
  if (!supabase) {
    const e = demoStore().entries.find((x) => x.counterpart_phone === phone && x.contact_id && x.contact_id !== excludeId);
    const r = e && demoRows().find((p) => p.id === e.contact_id);
    return r ? toPicked(r) : null;
  }
  let q = requireSupabase().from('ledger_entries').select('contact_id').eq('counterpart_phone', phone).not('contact_id', 'is', null);
  if (excludeId) q = q.neq('contact_id', excludeId);
  // 가장 먼저 이 번호로 적힌 분 (같은 번호 표시가 가리키는 쪽과 같게)
  const { data, error } = await q.order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  const cid = (data as { contact_id: string } | null)?.contact_id;
  return cid ? fetchPickedPerson(cid) : null;
}

/** 새로 적은 번호를 같은 분의 번호 없는 기록에도 채운다 */
export async function fillPhone(contactId: string, phone: string) {
  if (!supabase) return;
  const { error } = await requireSupabase().from('ledger_entries').update({ counterpart_phone: phone }).eq('contact_id', contactId).is('counterpart_phone', null);
  if (error) throw error;
}

/**
 * 기기 저장: 지인 경조사 일정 넣기 (서버 add_calendar_item과 같은 규칙).
 * 고른 지인이면 관계를 바꾸고, 안 골랐으면 새 지인(이름만으로 같은 사람이라 정하지 않는다). 마음을 냈으면 장부에도 남기고 잇는다.
 */
export function addLocalCalendarItem(p: {
  title: string; name: string; eventType: EventType; customType?: string | null; categoryId?: string | null; mode: CalendarItem['mode']; startsAt: string; allDay: boolean;
  venue: string | null; memo: string | null; contactId: string | null; group: string | null;
  give: null | { amount: number | null; giftNote: string | null; method: LedgerEntry['method']; methodNote: string | null };
}): boolean {
  let contactId = p.contactId;
  if (contactId) {
    const c = localDb.contacts.find((x) => x.id === contactId);
    if (c) c.group_label = p.group?.slice(0, 20) || null;
  } else if (p.name) contactId = newLocalContact(p.name, p.group).id;
  const item: CalendarItem = {
    id: newLocalId(), owner_id: LOCAL_OWNER, title: p.title, event_type: p.eventType, mode: p.mode, starts_at: p.startsAt, all_day: p.allDay,
    venue_name: p.venue, counterpart_name: p.name || null, memo: p.memo, notification_id: null, event_slug: null, ledger_entry_id: null,
    followup_dismissed: false, contact_id: contactId, category_id: p.categoryId ?? null, created_at: nowIso(),
  };
  localDb.items.push(item);
  if (p.give) {
    const e = saveLocalEntry({
      direction: 'given', counterpart_name: p.name || p.title, amount: p.give.amount, gift_note: p.give.giftNote, event_type: p.eventType,
      custom_type: p.customType ?? null, category_id: p.categoryId ?? null,
      event_date: kstDateKey(new Date(p.startsAt)), method: p.give.amount == null ? null : p.give.method, method_note: p.give.amount == null ? null : p.give.methodNote,
      contact_id: contactId, group_label: p.group?.slice(0, 20) || null,
    });
    if (!e) return false;
    item.ledger_entry_id = e.id;
  }
  return saveLocal();
}
