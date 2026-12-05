import { Link } from 'react-router';
import { eventTypeLabel, type OndayEvent } from '@onday/shared';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { GiftFollowups } from '../../components/GiftFollowups';

/** 주최자 대시보드: 내 행사 목록 */
export function DashboardPage() {
  const { session, profile } = useAuth();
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
