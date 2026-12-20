import type { Category } from '@onday/shared';
import { requireSupabase, supabase } from './supabase';
import { LOCAL } from './mode';
import { LOCAL_OWNER, localDb, newLocalId, nowIso, saveLocal } from './local';

/**
 * 내 카테고리 ('기타' 경조사를 묶는 이름). 서버·기기 저장·예시 모두 같은 함수로.
 * 기록에는 category_id와 함께 이름(custom_type)도 넣는다: 화면은 이름 글자를 그대로 쓰고,
 * 이름을 바꾸거나 합치면 서버(트리거·merge_categories)나 여기(기기)가 이어진 기록 이름도 바꾼다.
 * 불러오기: 사람마다 수십 개라 한 번에 받는다 (요청 1건).
 */
export const CATEGORY_MAX = 20;
/** 처음에 칩으로 권하는 이름 (누르면 만든다) */
export const CATEGORY_SUGGEST = ['생일', '집들이', '승진', '퇴임', '졸업'];

let demo: Category[] = [
  { id: 'demo-cat-1', owner_id: 'demo-owner', name: '생일', created_at: '' },
  { id: 'demo-cat-2', owner_id: 'demo-owner', name: '집들이', created_at: '' },
];

const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, 'ko');
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, CATEGORY_MAX);

export async function fetchCategories(): Promise<Category[]> {
  if (!supabase) return [...(LOCAL ? localDb.categories : demo)].sort(byName);
  const { data, error } = await supabase.from('categories').select('id, owner_id, name, created_at').order('name').limit(500);
  if (error) throw error;
  return (data ?? []) as Category[];
}

/** 만들기. 같은 이름이 있으면 그것을 돌려준다 */
export async function createCategory(raw: string, ownerId: string | null): Promise<Category> {
  const name = cleanName(raw);
  if (!name) throw new Error('empty');
  if (!supabase) {
    const list = LOCAL ? localDb.categories : demo;
    const old = list.find((c) => c.name === name);
    if (old) return old;
    const c: Category = { id: newLocalId(), owner_id: LOCAL ? LOCAL_OWNER : 'demo-owner', name, created_at: nowIso() };
    if (LOCAL) {
      localDb.categories.push(c);
      if (!saveLocal()) throw new Error('storage_full');
    } else demo = [...demo, c];
    return c;
  }
  const sb = requireSupabase();
  const { data, error } = await sb.from('categories').insert({ owner_id: ownerId, name }).select('id, owner_id, name, created_at').single();
  if (!error) return data as Category;
  // 같은 이름이 이미 있다(unique): 그것을 쓴다
  const { data: old } = await sb.from('categories').select('id, owner_id, name, created_at').eq('name', name).maybeSingle();
  if (old) return old as Category;
  throw error;
}

export async function renameCategory(id: string, raw: string) {
  const name = cleanName(raw);
  if (!name) throw new Error('empty');
  if (!supabase) {
    const list = LOCAL ? localDb.categories : demo;
    if (list.some((c) => c.name === name && c.id !== id)) throw new Error('duplicate');
    const c = list.find((x) => x.id === id);
    if (!c) return;
    const old = c.name;
    c.name = name;
    if (LOCAL) {
      for (const e of localDb.ledger) if (e.category_id === id) e.custom_type = name;
      for (const it of localDb.items) if (it.category_id === id && it.counterpart_name && it.title === `${it.counterpart_name}님 ${old}`) it.title = `${it.counterpart_name}님 ${name}`;
      saveLocal();
    }
    return;
  }
  const { error } = await requireSupabase().from('categories').update({ name }).eq('id', id);
  if (error) throw error.code === '23505' ? new Error('duplicate') : error;
}

/** other의 기록을 keep으로 옮기고 other를 지운다 */
export async function mergeCategories(keep: string, other: string) {
  if (!supabase) {
    const list = LOCAL ? localDb.categories : demo;
    const k = list.find((c) => c.id === keep);
    const o = list.find((c) => c.id === other);
    if (!k || !o) return;
    if (LOCAL) {
      for (const e of localDb.ledger) if (e.category_id === other) Object.assign(e, { category_id: keep, custom_type: k.name });
      for (const it of localDb.items)
        if (it.category_id === other) {
          it.category_id = keep;
          if (it.counterpart_name && it.title === `${it.counterpart_name}님 ${o.name}`) it.title = `${it.counterpart_name}님 ${k.name}`;
        }
      localDb.categories.splice(localDb.categories.indexOf(o), 1);
      saveLocal();
    } else demo = demo.filter((c) => c.id !== other);
    return;
  }
  const { error } = await requireSupabase().rpc('merge_categories', { p_keep: keep, p_other: other });
  if (error) throw error;
}

/** 지우기: 기록은 남고 카테고리 연결만 끊긴다 (이름 글자는 기록에 남는다) */
export async function deleteCategory(id: string) {
  if (!supabase) {
    if (LOCAL) {
      const i = localDb.categories.findIndex((c) => c.id === id);
      if (i >= 0) localDb.categories.splice(i, 1);
      for (const e of localDb.ledger) if (e.category_id === id) e.category_id = null;
      for (const it of localDb.items) if (it.category_id === id) it.category_id = null;
      saveLocal();
    } else demo = demo.filter((c) => c.id !== id);
    return;
  }
  const { error } = await requireSupabase().from('categories').delete().eq('id', id);
  if (error) throw error;
}

/**
 * 엑셀로 올린 기록의 '기타' 이름을 내 카테고리에 잇는다: 같은 이름이 있으면 그것에, 없으면 새로 만든다.
 * 'ㅇㅇ 생일'처럼 따로 생긴 이름은 나중에 내 카테고리에서 합치면 된다.
 * 요청 수(서버): 불러오기 1 + (새 이름이 있으면) 만들기 1 + 다시 불러오기 1
 */
export async function attachCategories<T extends { event_type?: string | null; custom_type?: string | null }>(
  rows: T[],
  ownerId: string | null,
): Promise<Array<T & { category_id: string | null }>> {
  const names = [...new Set(rows.filter((r) => r.event_type === 'other' && r.custom_type?.trim()).map((r) => cleanName(r.custom_type!)))];
  const byName = new Map<string, string>();
  if (names.length) {
    if (!supabase) {
      for (const n of names) byName.set(n, (await createCategory(n, ownerId)).id);
    } else {
      const sb = requireSupabase();
      const load = async () => {
        const { data, error } = await sb.from('categories').select('id, name').limit(1000);
        if (error) throw error;
        for (const c of data as Array<{ id: string; name: string }>) byName.set(c.name, c.id);
      };
      await load();
      const missing = names.filter((n) => !byName.has(n));
      if (missing.length) {
        const { error } = await sb.from('categories').upsert(missing.map((name) => ({ owner_id: ownerId, name })), { onConflict: 'owner_id,name', ignoreDuplicates: true });
        if (error) throw error;
        await load();
      }
    }
  }
  return rows.map((r) => {
    const n = r.event_type === 'other' && r.custom_type?.trim() ? cleanName(r.custom_type) : null;
    return { ...r, custom_type: n ?? r.custom_type ?? null, category_id: n ? (byName.get(n) ?? null) : null };
  });
}
