import type { Invitation, PublicEvent } from '@onday/shared';
import { requireSupabase, supabase } from './supabase';
import { DEMO_EVENTS, DEMO_INVITATIONS, isDemoSlug } from './demo';
import { HAS_API } from './url';

export async function fetchPublicEvent(slug: string): Promise<PublicEvent | null> {
  // 예시 행사는 실제 서비스에서도 보인다 (메인 화면 '하객 화면 미리 보기')
  if (!supabase || isDemoSlug(slug)) return DEMO_EVENTS[slug] ?? null;
  const { data, error } = await requireSupabase().rpc('get_public_event', { p_slug: slug });
  if (error) throw error;
  return (data as PublicEvent | null) ?? null;
}

export async function fetchInvitation(token: string): Promise<Invitation | null> {
  if (!supabase || token in DEMO_INVITATIONS) return DEMO_INVITATIONS[token] ?? null;
  const { data, error } = await requireSupabase().rpc('get_invitation', { p_token: token });
  if (error) throw error;
  return (data as Invitation | null) ?? null;
}

export interface SubmitInput {
  slug: string;
  sideId: string | null;
  guestName: string;
  amount: number;
  memo: string;
  message: string;
  method: 'transfer' | 'in_person';
}

export type SubmitResult =
  | { ok: true; id: string; claimToken: string }
  | { ok: false; error: 'rate_limited' | 'not_found' | 'invalid_input' | 'server_error' | 'network' };

/** 하객 신고는 Worker(/api)를 거친다. 브라우저가 테이블에 직접 쓰지 않는다. */
export async function submitContribution(input: SubmitInput): Promise<SubmitResult> {
  // 미리보기(예시 행사 또는 API 없는 정적 배포): 저장하지 않고 성공 처리
  if (isDemoSlug(input.slug) || !HAS_API) return { ok: true, id: 'demo', claimToken: 'demo' };
  try {
    const res = await fetch('/api/guest/contributions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; claim_token?: string; error?: string };
    if (res.ok && body.id && body.claim_token) return { ok: true, id: body.id, claimToken: body.claim_token };
    return { ok: false, error: (body.error as Exclude<SubmitResult, { ok: true }>['error']) ?? 'server_error' };
  } catch {
    return { ok: false, error: 'network' };
  }
}

/** 수요 검증용 클릭 집계. 실패해도 사용자 흐름을 막지 않는다. */
export function trackMetric(slug: string, action: string): void {
  if (!HAS_API || isDemoSlug(slug)) return;
  const body = JSON.stringify({ slug, action });
  if (navigator.sendBeacon) {
    navigator.sendBeacon('/api/guest/metric', new Blob([body], { type: 'application/json' }));
  } else {
    void fetch('/api/guest/metric', { method: 'POST', body, keepalive: true }).catch(() => {});
  }
}

/** 신고 후 가입하면 기록을 가져갈 수 있도록 claim 토큰을 기기에 보관한다. */
const CLAIM_KEY = 'onday.pendingClaims';
export function savePendingClaim(id: string, token: string): void {
  const list = loadPendingClaims().filter((c) => c.id !== id);
  list.push({ id, token });
  localStorage.setItem(CLAIM_KEY, JSON.stringify(list));
}
export function loadPendingClaims(): Array<{ id: string; token: string }> {
  try {
    return JSON.parse(localStorage.getItem(CLAIM_KEY) ?? '[]');
  } catch {
    return [];
  }
}
/** 로그인 직후 호출: 보관한 신고를 내 계정에 연결한다. */
export async function claimPendingContributions(): Promise<number> {
  const sb = requireSupabase();
  const pending = loadPendingClaims();
  const left: typeof pending = [];
  let claimed = 0;
  for (const c of pending) {
    const { error } = await sb.rpc('claim_contribution', { p_id: c.id, p_token: c.token });
    if (!error) claimed++;
    else if (error.message !== 'invalid_claim') left.push(c); // 네트워크 오류 등은 다음에 재시도
  }
  localStorage.setItem(CLAIM_KEY, JSON.stringify(left));
  return claimed;
}
