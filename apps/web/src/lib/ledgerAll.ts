import type { LedgerEntry } from '@onday/shared';
import { DEMO_LEDGER } from './demo';
import { requireSupabase, supabase } from './supabase';

/** Supabase가 한 요청에 돌려주는 최대 행 수 (기본값, 공식 문서). 이보다 크게 잡으면 잘린다 */
const CHUNK = 1000;

/**
 * 장부 전체를 1000건씩 나눠 끝까지 받는다. 엑셀 내려받기·올릴 때 중복 확인처럼 '전부'가 필요한 작업에서만,
 * 그것도 사용자가 누를 때만 부른다 (화면을 열 때 부르지 않는다).
 * eventId를 주면 그 내 경조사의 받은 기록만.
 */
export async function fetchAllLedger(eventId?: string): Promise<LedgerEntry[]> {
  if (!supabase) return eventId ? DEMO_LEDGER.filter((e) => e.direction === 'received') : DEMO_LEDGER;
  const sb = requireSupabase();
  const out: LedgerEntry[] = [];
  for (let from = 0; ; from += CHUNK) {
    let q = sb.from('ledger_entries').select('*').order('created_at', { ascending: false }).order('id').range(from, from + CHUNK - 1);
    if (eventId) q = q.eq('event_id', eventId);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data as LedgerEntry[]));
    if (data.length < CHUNK) return out;
  }
}
