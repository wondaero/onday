/**
 * Cloudflare Worker 진입점.
 *  - 정적 자산(dist)은 wrangler.jsonc의 assets 설정이 서빙한다 (SPA fallback 포함).
 *  - /api/* 만 이 코드로 들어온다 (run_worker_first).
 *  - scheduled: Supabase 무료 플랜 일시정지 방지용 일일 핑.
 */
import { parseAmount } from '@onday/shared';

export interface Env {
  SUPABASE_URL: string;
  /** Supabase 비밀 키(sb_secret_…). RLS를 건너뛰는 서버 전용 키 */
  SUPABASE_SECRET_KEY: string;
  IP_HASH_SALT: string;
}

const METRIC_ACTIONS = new Set([
  'wreath_click',
  'toss_click',
  'kakaopay_click',
  'account_copy',
  'signup_prompt_click',
]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 원본 IP는 저장하지 않고, 솔트를 섞은 해시만 요청 횟수 제한에 쓴다. */
async function ipHash(req: Request, env: Env): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  return sha256Hex(`${env.IP_HASH_SALT}:${ip}`);
}

async function rpc(env: Env, fn: string, args: Record<string, unknown>): Promise<Response> {
  return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      // 새 비밀 키는 JWT가 아니라 apikey 헤더에만 넣는다 (Authorization: Bearer로 보내면 Invalid JWT로 거절될 수 있음).
      // Supabase가 이 키를 service_role 권한으로 바꿔 준다. 공식 문서: getting-started/api-keys
      apikey: env.SUPABASE_SECRET_KEY,
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
  });
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/** POST /api/guest/contributions — 하객 "보냈어요" 신고 */
async function submitContribution(req: Request, env: Env): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const slug = str(body.slug, 64);
  const guestName = str(body.guestName, 40);
  const amount = typeof body.amount === 'number' ? body.amount : parseAmount(String(body.amount ?? ''));
  const sideId = str(body.sideId, 64);
  if (!slug || !guestName || !amount || amount <= 0 || amount > 100_000_000) {
    return json({ error: 'invalid_input' }, 400);
  }

  const res = await rpc(env, 'submit_contribution', {
    p_slug: slug,
    p_side_id: sideId,
    p_guest_name: guestName,
    p_amount: amount,
    p_memo: str(body.memo, 100),
    p_message: str(body.message, 1000),
    p_ip_hash: await ipHash(req, env),
    p_method: body.method === 'in_person' ? 'in_person' : 'transfer',
  });
  if (res.ok) return json(await res.json());

  const err = (await res.json().catch(() => ({}))) as { message?: string };
  if (err.message === 'rate_limited') return json({ error: 'rate_limited' }, 429);
  if (err.message === 'event_not_found') return json({ error: 'not_found' }, 404);
  if (err.message === 'invalid_side') return json({ error: 'invalid_input' }, 400);
  console.error('submit_contribution failed', res.status, err);
  return json({ error: 'server_error' }, 502);
}

/** POST /api/guest/metric — 수요 검증용 클릭 집계 (예: 화환 보내기) */
async function recordMetric(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const slug = str(body.slug, 64);
  const action = str(body.action, 40);
  if (!slug || !action || !METRIC_ACTIONS.has(action)) return json({ error: 'invalid_input' }, 400);
  const res = await rpc(env, 'record_metric', { p_slug: slug, p_action: action });
  return new Response(null, { status: res.ok ? 204 : 502 });
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return json({ ok: true });
    if (req.method === 'POST' && url.pathname === '/api/guest/contributions') {
      return submitContribution(req, env);
    }
    if (req.method === 'POST' && url.pathname === '/api/guest/metric') {
      return recordMetric(req, env);
    }
    // TODO(MVP-10): POST /api/push/notify — 새 신고 시 주최자에게 Web Push(VAPID) 발송
    return json({ error: 'not_found' }, 404);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      rpc(env, 'ping', {}).then((r) => {
        if (!r.ok) console.error('supabase ping failed', r.status);
      }),
    );
    // 개인정보 처리방침: IP 변환값은 7일 뒤 삭제
    ctx.waitUntil(
      rpc(env, 'purge_old_ip_hashes', {}).then((r) => {
        if (!r.ok) console.error('purge_old_ip_hashes failed', r.status);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
