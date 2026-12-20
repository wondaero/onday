import type { SupabaseClient } from '@supabase/supabase-js';
import { clearLocal, localDb } from './local';

/**
 * 로그인 없이 적은 기기 기록을 로그인한 계정으로 옮긴다.
 * - 기기 기록 id는 처음부터 UUID라 같은 id로 넣고, 이미 있는 id는 건너뛴다(ignoreDuplicates) → 옮기다 끊겨 다시 해도 중복 없음.
 * - 사람(지인) 정하기는 서버 규칙을 따른다: 번호가 있는 분은 지인을 비워 보내 서버가 번호로 정한다
 *   (이미 계정에 같은 번호·이름의 지인이 있으면 그분에게 붙는다). 번호가 없는 분은 기기에서 묶은 그대로 새 지인으로 만든다
 *   (번호 없는 동명이인은 프로그램이 묶지 않는다는 원칙 그대로).
 * - 다 옮기면 기기 기록을 지운다.
 * - 내 카테고리는 이름으로 맞춘다: 계정에 같은 이름이 있으면 그것에, 없으면 새로 만든다 (계정 안 이름은 하나뿐).
 * 요청 수: 카테고리 2~3 + 지인 1 + 기록 ⌈n/200⌉ + 번호 지인 확인 ⌈k/200⌉ + 일정 ⌈m/200⌉ + 합친 기록 1
 */
const CHUNK = 200;

export interface MoveResult {
  entries: number;
  items: number;
}

export async function moveLocalToAccount(sb: SupabaseClient, ownerId: string): Promise<MoveResult> {
  const ledger = [...localDb.ledger];
  const items = [...localDb.items];
  const contacts = [...localDb.contacts];
  const merges = [...localDb.merges];

  // 0) 내 카테고리: 기기 id → 계정 id (이름으로)
  const catMap = new Map<string, string>();
  if (localDb.categories.length) {
    const fetchNames = async () => {
      const { data, error } = await sb.from('categories').select('id, name').limit(1000);
      if (error) throw error;
      return new Map((data as Array<{ id: string; name: string }>).map((c) => [c.name, c.id]));
    };
    let byName = await fetchNames();
    const missing = localDb.categories.filter((c) => !byName.has(c.name));
    if (missing.length) {
      const { error } = await sb.from('categories').upsert(
        missing.map((c) => ({ id: c.id, owner_id: ownerId, name: c.name })),
        { onConflict: 'owner_id,name', ignoreDuplicates: true },
      );
      if (error) throw error;
      byName = await fetchNames();
    }
    for (const c of localDb.categories) {
      const id = byName.get(c.name);
      if (id) catMap.set(c.id, id);
    }
  }
  const cat = (id: string | null | undefined) => (id ? (catMap.get(id) ?? null) : null);

  // 번호가 있는 지인 / 없는 지인
  const phoneContacts = new Set(ledger.filter((e) => e.counterpart_phone && e.contact_id).map((e) => e.contact_id!));
  const plain = contacts.filter((c) => !phoneContacts.has(c.id));

  // 1) 번호 없는 지인: 그대로 만든다
  if (plain.length) {
    for (let i = 0; i < plain.length; i += CHUNK) {
      const { error } = await sb.from('contacts').upsert(
        plain.slice(i, i + CHUNK).map((c) => ({ id: c.id, owner_id: ownerId, name: c.name, group_label: c.group_label, notify_excluded: c.notify_excluded })),
        { onConflict: 'id', ignoreDuplicates: true },
      );
      if (error) throw error;
    }
  }

  // 2) 기록
  for (let i = 0; i < ledger.length; i += CHUNK) {
    const rows = ledger.slice(i, i + CHUNK).map((e) => ({
      id: e.id, owner_id: ownerId, direction: e.direction, counterpart_name: e.counterpart_name, counterpart_phone: e.counterpart_phone,
      amount: e.amount, gift_note: e.gift_note, event_type: e.event_type, custom_type: e.custom_type ?? null, event_date: e.event_date,
      date_precision: e.date_precision, needs_check: e.needs_check || (e.amount == null && !e.gift_note), memo: e.memo, group_label: e.group_label,
      method: e.method, method_note: e.method_note, thanked_at: e.thanked_at ?? null, category_id: cat(e.category_id),
      // 번호가 있는 분은 서버가 번호로 정한다
      contact_id: e.contact_id && !phoneContacts.has(e.contact_id) ? e.contact_id : null,
      created_at: e.created_at,
    }));
    const { error } = await sb.from('ledger_entries').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  // 3) 번호 있는 지인이 서버에서 누구로 정해졌는지 (그분의 첫 기록으로 확인)
  const contactMap = new Map<string, string>(plain.map((c) => [c.id, c.id]));
  const firstOf = new Map<string, string>();
  for (const e of ledger) if (e.contact_id && phoneContacts.has(e.contact_id) && e.counterpart_phone && !firstOf.has(e.contact_id)) firstOf.set(e.contact_id, e.id);
  const firstIds = [...firstOf.values()];
  for (let i = 0; i < firstIds.length; i += CHUNK) {
    const { data, error } = await sb.from('ledger_entries').select('id, contact_id').in('id', firstIds.slice(i, i + CHUNK));
    if (error) throw error;
    const byEntry = new Map((data as Array<{ id: string; contact_id: string | null }>).map((r) => [r.id, r.contact_id]));
    for (const [local, entryId] of firstOf) {
      const sid = byEntry.get(entryId);
      if (sid) contactMap.set(local, sid);
    }
  }
  // 번호 있는 분의 번호 없는 기록(합치기 등으로 생긴 것)이 있으면 같은 지인으로
  const orphan = ledger.filter((e) => e.contact_id && phoneContacts.has(e.contact_id) && !e.counterpart_phone && contactMap.get(e.contact_id));
  for (const e of orphan) await sb.from('ledger_entries').update({ contact_id: contactMap.get(e.contact_id!) }).eq('id', e.id).is('contact_id', null);

  // 4) 지인 경조사 일정
  for (let i = 0; i < items.length; i += CHUNK) {
    const rows = items.slice(i, i + CHUNK).map((c) => ({
      id: c.id, owner_id: ownerId, title: c.title, event_type: c.event_type, mode: c.mode, starts_at: c.starts_at, all_day: c.all_day,
      venue_name: c.venue_name, counterpart_name: c.counterpart_name, memo: c.memo, ledger_entry_id: c.ledger_entry_id,
      followup_dismissed: c.followup_dismissed, category_id: cat(c.category_id), contact_id: c.contact_id ? (contactMap.get(c.contact_id) ?? null) : null, created_at: c.created_at,
    }));
    const { error } = await sb.from('calendar_items').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  // 5) 합친 기록 (누구를 언제 왜 합쳤는지)
  const mrows = merges
    .filter((m) => contactMap.get(m.contact_id))
    .map((m) => ({ id: m.id, owner_id: ownerId, contact_id: contactMap.get(m.contact_id)!, merged_name: m.merged_name, merged_group: m.merged_group, note: m.note, created_at: m.created_at }));
  if (mrows.length) {
    const { error } = await sb.from('contact_merges').upsert(mrows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  clearLocal();
  return { entries: ledger.length, items: items.length };
}
