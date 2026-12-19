import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO, LOCAL } from './mode';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * 예시 모드(/dev)이거나 환경 변수가 없으면 null.
 * null이면 각 화면은 예시 데이터로 그린다. 실제 주소에서 서버가 없을 때는 ServerGate가 화면을 막는다.
 */
const client: SupabaseClient | null =
  !DEMO && url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

/** 서버 연결 (로그인·하객 화면·사진 주소). 기기 저장 모드에서도 쓴다. 예시 모드면 null */
export const serverClient = client;

/**
 * 내 장부·달력·행사 데이터용. 기기 저장 모드(로그인 없이 이용)면 null → 화면은 기기 저장소(lib/local)로 그린다.
 */
export const supabase: SupabaseClient | null = LOCAL ? null : client;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase 환경 변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.');
  return supabase;
}

/** 로그인·하객 화면용 (기기 저장 모드에서도 서버에 닿는다) */
export function requireServer(): SupabaseClient {
  if (!serverClient) throw new Error('Supabase 환경 변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.');
  return serverClient;
}
