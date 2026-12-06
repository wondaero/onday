import type { LedgerEntry } from '@onday/shared';
import { DEMO_LEDGER, DEMO_RECEIVED } from './demo';
import { requireSupabase, supabase } from './supabase';

/** Supabase가 한 요청에 돌려주는 최대 행 수 (기본값, 공식 문서). 이보다 크게 잡으면 잘린다 */
const CHUNK = 1000;

/**
 * 장부 전체를 1000건씩 나눠 끝까지 받는다. 엑셀 내려받기·올릴 때 중복 확인처럼 '전부'가 필요한 작업에서만,
 * 그것도 사용자가 누를 때만 부른다 (화면을 열 때 부르지 않는다).
 * eventId를 주면 그 내 경조사의 받은 기록만.
 */
export async function fetchAllLedger(eventId?: string): Promise<LedgerEntry[]> {
  if (!supabase) return eventId ? DEMO_RECEIVED : DEMO_LEDGER;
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

/**
 * 1000건씩 이어서 끝까지 받는다 (Supabase 한 요청 최대 1000행). page(from, to)는 정렬이 고정된 쿼리여야 한다.
 */
export async function fetchAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += CHUNK) {
    const { data, error } = await page(from, from + CHUNK - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < CHUNK) return out;
  }
}

/**
 * 달력·경조사 탭이 쓰는 장부: 낸 기록 + 행사가 정해지지 않은 옛 받은 기록만.
 * 내 경조사에서 받은 기록(행사 하나에 수백 건)은 그 행사 한 줄 안에 있으므로 받지 않는다. 필요한 열만.
 */
export function fetchGivenAndLoose<T>(cols: string, opts: { datedOnly?: boolean } = {}): Promise<T[]> {
  const sb = requireSupabase();
  return fetchAllPages<T>((from, to) => {
    let q = sb.from('ledger_entries').select(cols).or('direction.eq.given,event_id.is.null');
    if (opts.datedOnly) q = q.not('event_date', 'is', null);
    return q.order('created_at', { ascending: true }).order('id').range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: unknown }>;
  });
}
