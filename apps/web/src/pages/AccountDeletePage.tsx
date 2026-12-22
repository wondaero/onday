import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useAuth } from '../lib/auth';
import { requireServer, serverClient } from '../lib/supabase';
import { useQuery } from '../lib/useQuery';
import { PHOTO_BUCKET } from '../lib/photo';
import { KAKAO_SDK_ENABLED, loadKakao } from '../lib/kakaoShare';
import { CONTACT_EMAIL } from './PrivacyPage';

/**
 * 계정 삭제(탈퇴). 되돌릴 수 없어 두 단계로 확인한다.
 *  1) 지워지는 것·남는 것을 보여 주고 '탈퇴'를 직접 적게 한다
 *  2) 카카오로 다시 로그인해 본인 확인 → 돌아오면 마지막으로 [계정 삭제]
 * 순서: 내 행사 사진 지우기(Storage API, SQL로는 못 지움) → delete_my_account() → 카카오 연결 끊기 → 로그아웃.
 * 카카오 연결 끊기에는 카카오 토큰이 필요한데, Supabase는 로그인 직후 세션에만 넣어 준다(provider_token, 갱신되면 사라짐).
 * 그래서 다시 로그인한다. 연결 끊기가 안 돼도 계정은 지우고, 카카오에서 직접 끊는 방법을 알려 준다.
 */
const FLAG = 'onday.withdraw';
const FRESH_MS = 10 * 60 * 1000;
const WORD = '탈퇴';

function reauthed(): boolean {
  const t = Number(sessionStorage.getItem(FLAG) ?? 0);
  return t > 0 && Date.now() - t < FRESH_MS;
}

async function fetchMyEvents(): Promise<Array<{ id: string; title: string }>> {
  const sb = serverClient;
  if (!sb) return [];
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return [];
  const { data, error } = await sb.from('events').select('id, title').eq('owner_id', u.user.id).order('starts_at').limit(1000);
  if (error) throw error;
  return data ?? [];
}

export function AccountDeletePage() {
  const { session, loading, signInWithKakao, signOut } = useAuth();
  const { data: events } = useQuery(fetchMyEvents, [session?.user.id]);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { unlinked: boolean }>(null);

  if (done)
    return (
      <main className="page">
        <h1>계정을 삭제했어요</h1>
        <p>그동안 온데이를 써 주셔서 고마워요.</p>
        {!done.unlinked && (
          <p className="small muted">
            카카오와의 연결은 끊지 못했어요. 카카오계정 설정의 <b>연결된 서비스 관리</b>에서 '온데이'를 끊을 수 있어요. 온데이에 남은 계정 정보는 이미 지웠어요.
          </p>
        )}
        <Link className="btn btn-block" to="/">
          처음으로
        </Link>
      </main>
    );
  if (!loading && serverClient && !session) return <Navigate to="/login" replace />;

  const token = session?.provider_token ?? null;
  const ready = !!session && reauthed() && !!token;

  async function startReauth() {
    if (word.trim() !== WORD) return setError(`확인을 위해 '${WORD}'라고 적어 주세요.`);
    if (!serverClient) return alert('예시 화면이라 삭제되지 않아요.');
    sessionStorage.setItem(FLAG, String(Date.now()));
    await signInWithKakao('/me/delete');
  }

  async function run() {
    const sb = requireServer();
    setBusy(true);
    setError(null);
    // 1) 내가 만든 행사의 대표 사진 (행사 id 폴더)
    for (const ev of events ?? []) {
      const files = await sb.storage.from(PHOTO_BUCKET).list(ev.id);
      if (files.data?.length) await sb.storage.from(PHOTO_BUCKET).remove(files.data.map((f) => `${ev.id}/${f.name}`));
    }
    // 2) 계정과 기록
    const { error: delError } = await sb.rpc('delete_my_account');
    if (delError) {
      setBusy(false);
      return setError('삭제하지 못했어요. 잠시 뒤 다시 해 주세요. 계속 안 되면 문의 메일로 알려 주세요.');
    }
    // 3) 카카오 연결 끊기 (실패해도 계정은 이미 지웠다)
    let unlinked = false;
    if (KAKAO_SDK_ENABLED && token) {
      try {
        const k = await loadKakao();
        k.Auth.setAccessToken(token);
        await k.API.request({ url: '/v1/user/unlink' });
        unlinked = true;
      } catch {
        unlinked = false;
      }
    }
    sessionStorage.removeItem(FLAG);
    await signOut().catch(() => {});
    setDone({ unlinked });
  }

  const owned = events ?? [];
  return (
    <main className="page">
      <h1>계정 삭제</h1>
      <p className="muted">삭제하면 되돌릴 수 없어요. 아래 내용을 확인해 주세요.</p>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>지워지는 것</h2>
        <ul className="delete-list">
          <li>내 장부 (보낸·받은 마음, 메모)</li>
          <li>지인 목록·관계, 달력 일정, 내 카테고리</li>
          <li>전화번호·서로 찾기 설정</li>
          <li>
            내가 만든 행사{owned.length ? ` ${owned.length}개` : ''}와 그 행사의 하객 기록·사진
            {owned.length > 0 && (
              <span className="small muted" style={{ display: 'block' }}>
                {owned.map((e) => e.title).join(', ')} · 함께 관리하는 분이 있으면 그분 화면에서도 사라져요.
              </span>
            )}
          </li>
        </ul>
        <h2>남는 것</h2>
        <ul className="delete-list">
          <li>내가 하객으로 남긴 기록: 주최 측 장부의 일부라 이름·금액이 남아요. 내 계정과의 연결만 끊겨요.</li>
          <li>다른 분이 장부에 적어 둔 내 이름: 그분의 기록이라 남아요. 연결만 끊겨요.</li>
          <li>이 기기에만 저장한 기록(로그인 없이 이용)은 계정과 상관없어 그대로 있어요.</li>
        </ul>
      </div>

      {ready ? (
        <div className="card">
          <p style={{ marginTop: 0 }}>
            본인 확인이 끝났어요. <b>지금 삭제하면 되돌릴 수 없어요.</b>
          </p>
          <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={() => void run()}>
            {busy ? '삭제하는 중…' : '계정 삭제'}
          </button>
          <Link className="btn btn-ghost btn-block" to="/host/menu" onClick={() => sessionStorage.removeItem(FLAG)}>
            취소
          </Link>
        </div>
      ) : (
        <div className="card">
          <label className="field">
            <span>확인을 위해 '{WORD}'라고 적어 주세요</span>
            <input className="input" value={word} onChange={(e) => setWord(e.target.value)} placeholder={WORD} autoComplete="off" />
          </label>
          <p className="small muted">카카오로 한 번 더 로그인해 본인을 확인한 뒤 마지막으로 한 번 더 물어요.</p>
          <button type="button" className="btn btn-danger btn-block" disabled={busy || word.trim() !== WORD} onClick={() => void startReauth()}>
            카카오로 본인 확인
          </button>
          <Link className="btn btn-ghost btn-block" to="/host/menu">
            취소
          </Link>
        </div>
      )}
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
      <p className="small muted">
        삭제가 안 되면 <b>{CONTACT_EMAIL}</b>로 알려 주세요. 10일 안에 처리해 드려요.
      </p>
    </main>
  );
}
