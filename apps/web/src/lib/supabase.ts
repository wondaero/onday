import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO } from './mode';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * 예시 모드(/dev)이거나 환경 변수가 없으면 null.
 * null이면 각 화면은 예시 데이터로 그린다. 실제 주소에서 서버가 없을 때는 ServerGate가 화면을 막는다.
 */
export const supabase: SupabaseClient | null =
  !DEMO && url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase 환경 변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.');
  return supabase;
}
