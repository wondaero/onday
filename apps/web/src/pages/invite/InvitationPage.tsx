import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { BRAND, describeHistoryForRecipient, type Invitation } from '@onday/shared';
import { fetchInvitation } from '../../lib/api';
import { useEventMode } from '../../lib/theme';
import { EventInfo } from '../../components/EventInfo';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';

/**
 * 알림 받는 사람 화면 /i/:token
 * 과거 이력: 축하 모드는 바로 보이고, 조의 모드는 접어 두고 눌러야 보인다.
 */
export function InvitationPage() {
  const { token = '' } = useParams();
  const [inv, setInv] = useState<Invitation | null | undefined>(undefined);
  const terms = useEventMode(inv?.event.mode);

  useEffect(() => {
    fetchInvitation(token).then(setInv, () => setInv(null));
  }, [token]);

  if (inv === undefined) return <p className="page muted">불러오는 중…</p>;
  if (inv === null)
    return (
      <main className="page">
        <h1>안내를 찾을 수 없습니다</h1>
      </main>
    );

  const condolence = inv.event.mode === 'condolence';
  const sender = inv.sender_name ?? '보내신 분';
  const lines = inv.history.map((h) => describeHistoryForRecipient(h, sender));

  return (
    <main className="page">
      <p className="muted">{sender}님이 소식을 전합니다.</p>
      <EventInfo event={inv.event} />

      {lines.length > 0 &&
        (condolence ? (
          <details className="card">
            <summary style={{ minHeight: 'var(--touch-min)', cursor: 'pointer', fontWeight: 'var(--weight-strong)' }}>지난 기록 보기</summary>
            <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </details>
        ) : (
          <section className="card">
            <h2>{sender}님과의 지난 기록</h2>
            <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
        ))}

      <div className="stack">
        <Link className="btn btn-primary btn-block" to={`/e/${inv.event.slug}`}>
          {terms.sendCta}
        </Link>
        <SaveToCalendar token={token} />
      </div>
      <p className="footer-brand">{condolence ? BRAND.name : BRAND.slogan}</p>
    </main>
  );
}

/**
 * 받은 알림을 내 달력에 저장. 로그인 안 했으면 카카오 로그인 후 돌아와 자동 저장한다.
 * 송금·확인 흐름을 막지 않도록 보조 버튼으로만 둔다.
 */
function SaveToCalendar({ token }: { token: string }) {
  const { session, loading, signInWithKakao } = useAuth();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'demo'>('idle');

  async function save() {
    if (!supabase) return setState('demo');
    if (!session) return void signInWithKakao(`/i/${token}?save=1`);
    setState('saving');
    const { error } = await supabase.rpc('save_invitation_to_calendar', { p_token: token });
    setState(error ? 'error' : 'saved');
  }

  // 로그인하고 돌아온 경우 자동 저장
  useEffect(() => {
    if (!loading && session && params.get('save') === '1') {
      setParams({}, { replace: true });
      void save();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, session]);

  if (state === 'saved')
    return (
      <p className="notice" style={{ margin: 0 }}>
        내 달력에 저장했어요. <Link to="/host">달력 보기</Link>
      </p>
    );
  return (
    <>
      <button className="btn btn-block" onClick={save} disabled={state === 'saving'}>
        {state === 'saving' ? '저장 중…' : '내 달력에 저장'}
      </button>
      {state === 'demo' && <p className="small muted">예시 화면에서는 저장되지 않습니다.</p>}
      {state === 'error' && <p className="small" style={{ color: 'var(--danger)' }}>저장하지 못했습니다.</p>}
    </>
  );
}
