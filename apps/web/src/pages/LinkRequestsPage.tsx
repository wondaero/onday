import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useAuth } from '../lib/auth';
import { requireServer as requireSupabase, serverClient as supabase } from '../lib/supabase';
import { useQuery } from '../lib/useQuery';
import { MatchingChoice } from '../components/MatchingChoice';

interface LinkRequest {
  owner_id: string;
  owner_name: string | null;
  status: 'pending' | 'accepted' | 'declined';
}

const DEMO: LinkRequest[] = [
  { owner_id: 'd1', owner_name: '김민수', status: 'pending' },
  { owner_id: 'd2', owner_name: '이영희', status: 'pending' },
];

export async function fetchLinkRequests(): Promise<LinkRequest[]> {
  if (!supabase) return DEMO;
  const { data } = await supabase.rpc('get_my_link_requests');
  return (data ?? []) as LinkRequest[];
}

/**
 * 연결 요청 /me/links
 * 내 전화번호로 장부에 나를 적어 둔 분들. 사람마다 "연동 / 연동 안 함"을 고른다.
 * 나와 그분이 모두 연동을 켰을 때(모두·골라서)만 요청이 생긴다. 연동하기 전에는 그분 장부에 내 가입 여부가 드러나지 않는다.
 * 이름만 보여 주고 금액·행사·건수는 보여 주지 않는다.
 */
export function LinkRequestsPage() {
  const { session } = useAuth();
  const { data, reload } = useQuery(fetchLinkRequests, []);
  const [local, setLocal] = useState<Record<string, LinkRequest['status']>>({});
  if (supabase && !session) return <Navigate to="/login" replace />;

  async function decide(r: LinkRequest, accept: boolean) {
    if (supabase) {
      const { error } = await requireSupabase().rpc('decide_link_request', { p_owner: r.owner_id, p_accept: accept });
      if (error) return alert('처리하지 못했습니다. 다시 시도해 주세요.');
      void reload();
    }
    setLocal((m) => ({ ...m, [r.owner_id]: accept ? 'accepted' : 'declined' }));
  }

  const list = (data ?? []).map((r) => ({ ...r, status: local[r.owner_id] ?? r.status }));
  const pending = list.filter((r) => r.status === 'pending');
  const decided = list.filter((r) => r.status !== 'pending');

  return (
    <main className="page">
      <h1>나를 장부에 적어 둔 분</h1>
      <p className="muted">
        아래 분들이 회원님 전화번호로 경조사 기록을 남겨 두었어요. 아는 분이면 <b>연동</b>을 눌러 주세요.
      </p>
      <div className="notice small">
        <b>연동하면</b> 두 분 장부가 서로 이어지고(한 번만 정하면 돼요), 서로의 경조사 알림을 앱에서 받아요. 그분 행사에 마음을 전하면 그분 하객 명단과 내 기록에 함께 남아요.
        <br />
        <b>연동 안 함</b>을 누르면 그분께 아무것도 알려지지 않아요. 그분은 회원님이 가입했는지도 알 수 없어요. 나중에 바꿀 수 있어요.
      </div>
      {!supabase && <p className="small muted">미리보기: 예시 요청입니다.</p>}

      {pending.length === 0 && <p className="muted">새 요청이 없어요.</p>}
      <ul className="list">
        {pending.map((r) => (
          <li key={r.owner_id} style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 100%' }}>
              <b>{r.owner_name ?? '이름 없는 회원'}</b>님
            </div>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => void decide(r, true)}>
              연동
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={() => void decide(r, false)}>
              연동 안 함
            </button>
          </li>
        ))}
      </ul>

      {decided.length > 0 && (
        <details style={{ marginTop: 'var(--space-5)' }}>
          <summary>정한 분 {decided.length}명 (바꾸기)</summary>
          <ul className="list">
            {decided.map((r) => (
              <li key={r.owner_id}>
                <div style={{ flex: 1 }}>
                  <b>{r.owner_name ?? '이름 없는 회원'}</b>님{' '}
                  <span className="badge">{r.status === 'accepted' ? '연동됨' : '연동 안 함'}</span>
                </div>
                <button className="btn btn-ghost small" onClick={() => void decide(r, r.status !== 'accepted')}>
                  {r.status === 'accepted' ? '연동 해제' : '연동'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div style={{ marginTop: 'var(--space-5)' }}>
        <MatchingChoice compact onDone={() => void reload()} />
      </div>
      <Link className="btn btn-block" to="/host" style={{ marginTop: 'var(--space-5)' }}>
        {pending.length ? '나중에 정하기' : '확인'}
      </Link>
    </main>
  );
}
