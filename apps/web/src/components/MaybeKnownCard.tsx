import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { requireSupabase, supabase } from '../lib/supabase';
import { useQuery } from '../lib/useQuery';
import { fetchLinkRequests } from '../pages/LinkRequestsPage';

/**
 * 지인 탭 맨 위: 알 수도 있는 지인 = 내 번호를 자기 장부에 적어 둔 가입자 (/me/links의 대기 요청).
 *  - 요청은 서버가 자동으로 만든다 (보낸 마음에 번호를 적을 때·번호 인증 때·연동 범위를 정할 때, 양쪽 모두 '알리지 않음'이 아닐 때만).
 *    [동기화]는 그 목록을 다시 불러온다.
 *  - 이름만 보인다 (전화번호·금액·행사·건수 없음): 번호를 잘못 적었으면 모르는 사람에게 가는 요청이므로.
 *  - 불러오기: RPC 1건, 대기 요청 행만 (이름·상태).
 */
export function MaybeKnownCard() {
  const { profile } = useAuth();
  const matchingOn = !supabase || profile?.phone_matching === true;
  const { data, reload, loading } = useQuery(async () => (matchingOn ? fetchLinkRequests() : []), [matchingOn]);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [synced, setSynced] = useState(false);

  if (!matchingOn)
    return (
      <div className="notice small maybe-known">
        <b>알 수도 있는 지인</b>
        <br />
        가입을 아는 분께 알리기(모두·골라서)를 고르면 내 번호를 장부에 적어 둔 온데이 회원을 찾아 드려요. 그분도 알리기를 켜 두었을 때만 보여요.{' '}
        <Link to="/me/links">정하러 가기</Link>
      </div>
    );

  const pending = (data ?? []).filter((r) => r.status === 'pending' && !(r.owner_id in done));

  async function decide(owner: string, accept: boolean) {
    if (supabase) {
      const { error } = await requireSupabase().rpc('decide_link_request', { p_owner: owner, p_accept: accept });
      if (error) return alert('처리하지 못했습니다. 다시 시도해 주세요.');
    }
    setDone((m) => ({ ...m, [owner]: accept }));
  }

  return (
    <section className="card maybe-known">
      <div className="give-head">
        <b>알 수도 있는 지인{pending.length > 0 && ` (${pending.length})`}</b>
        <button
          type="button"
          className="link-btn small"
          disabled={loading}
          onClick={() => {
            setSynced(false);
            void reload().then(() => setSynced(true));
          }}
        >
          {loading ? '확인하는 중…' : '동기화'}
        </button>
      </div>
      {pending.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {synced ? '새로 찾은 분이 없어요.' : '내 번호를 장부에 적어 둔 분이 생기면 여기에 나와요.'}
        </p>
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            내 번호를 장부에 적어 둔 분이에요. 아는 분이면 연동해 주세요. 연동 안 함은 그분께 알려지지 않아요.
          </p>
          <ul className="list">
            {pending.map((r) => (
              <li key={r.owner_id} style={{ flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 100%' }}>
                  <b>{r.owner_name ?? '이름 없는 회원'}</b>님
                </div>
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => void decide(r.owner_id, true)}>
                  연동
                </button>
                <button type="button" className="btn" style={{ flex: 1 }} onClick={() => void decide(r.owner_id, false)}>
                  연동 안 함
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link to="/me/links" className="link-btn small">
        정한 분 보기·설정
      </Link>
    </section>
  );
}
