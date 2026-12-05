import { Link } from 'react-router';
import { eventTypeLabel, type OndayEvent } from '@onday/shared';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { GiftFollowups } from '../../components/GiftFollowups';
import { fetchLinkRequests } from '../LinkRequestsPage';

/** 주최자 대시보드: 내 행사 목록 */
export function DashboardPage() {
  const { session, profile } = useAuth();
  const { data: linkReqs } = useQuery(fetchLinkRequests, []);
  const pendingLinks = (linkReqs ?? []).filter((r) => r.status === 'pending').length;
  const { data: events, loading } = useQuery(async () => {
    if (!supabase) return [] as OndayEvent[];
    const { data, error } = await supabase.from('events').select('*').order('starts_at', { ascending: false });
    if (error) throw error;
    return data as OndayEvent[];
  }, []);

  return (
    <main className="page">
      {profile && !profile.phone_verified && (
        <div className="notice small" style={{ marginBottom: 'var(--space-4)' }}>
          전화번호를 등록하면 지인이 내 번호로 남긴 기록이 내 장부에 이어져요.{' '}
          <Link to="/phone">등록하기</Link>
        </div>
      )}
      {pendingLinks > 0 && (
        <Link className="notice small" to="/me/links" style={{ display: 'block', marginBottom: 'var(--space-4)', color: 'inherit' }}>
          회원님을 장부에 적어 둔 분이 <b>{pendingLinks}명</b> 있어요. 아는 분인지 확인해 주세요 →
        </Link>
      )}
      <GiftFollowups />
      <Link className="btn btn-block" to="/host/ledger?new=1" style={{ marginBottom: 'var(--space-5)' }}>
        다른 행사에 낸 돈 기록하기
      </Link>
      <h1>내 행사</h1>
      {loading && <p className="muted">불러오는 중…</p>}
      {events?.length === 0 && (
        <div className="card stack">
          <p>아직 등록한 행사가 없습니다.</p>
          <Link className="btn btn-primary btn-block" to="/host/events/new">
            행사 등록하기
          </Link>
        </div>
      )}
      <ul className="list">
        {events?.map((ev) => (
          <li key={ev.id}>
            <Link to={`/host/events/${ev.id}`} style={{ flex: 1, textDecoration: 'none', color: 'inherit' }}>
              <span className="badge">{eventTypeLabel(ev.type, ev.custom_type)}</span>{' '}
              {session && ev.owner_id !== session.user.id && <span className="badge">공동 관리</span>}
              <div style={{ fontWeight: 700 }}>{ev.title}</div>
              <div className="small muted">{formatEventDate(ev.starts_at)}</div>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
