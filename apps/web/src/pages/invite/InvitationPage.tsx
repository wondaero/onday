import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { BRAND, describeHistoryForRecipient, type Invitation } from '@onday/shared';
import { fetchInvitation } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { useEventMode } from '../../lib/theme';
import { EventInfo } from '../../components/EventInfo';

/**
 * 알림 받는 사람 화면 /i/:token
 * 과거 이력: 축하 모드는 바로 보이고, 조의 모드는 접어 두고 눌러야 보인다.
 */
export function InvitationPage() {
  const { token = '' } = useParams();
  const [inv, setInv] = useState<Invitation | null | undefined>(undefined);
  const terms = useEventMode(inv?.event.mode);

  useEffect(() => {
    if (!supabase) return setInv(null);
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
            <summary style={{ minHeight: 'var(--touch-min)', cursor: 'pointer', fontWeight: 700 }}>지난 기록 보기</summary>
            <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </details>
        ) : (
          <section className="card">
            <h2>{sender}님과의 지난 기록</h2>
            <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
        ))}

      <Link className="btn btn-primary btn-block" to={`/e/${inv.event.slug}`}>
        {terms.sendCta}
      </Link>
      <p className="footer-brand">{condolence ? BRAND.name : BRAND.slogan}</p>
    </main>
  );
}
