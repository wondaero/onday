import { Link } from 'react-router';
import { eventTypeLabel, type OndayEvent } from '@onday/shared';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { DEMO_EVENTS } from '../../lib/demo';

/** 내 경조사 목록 (내 경조사 탭). 첫 화면은 달력 */
export function DashboardPage() {
  const { session } = useAuth();
  const { data: events, loading } = useQuery(async () => {
    if (!supabase) {
      // 미리보기: 예시 행사 하나
      const d = DEMO_EVENTS.demo!;
      return [{ ...d, id: 'demo', owner_id: 'demo-owner', public_slug: d.slug, join_token: 'demo', cover_photo_path: null, thanks_message: null, created_at: d.starts_at } as OndayEvent];
    }
    const { data, error } = await supabase.from('events').select('*').order('starts_at', { ascending: false });
    if (error) throw error;
    return data as OndayEvent[];
  }, []);

  return (
    <main className="page">
      <div className="page-head">
        <h1>내 경조사</h1>
        <Link className="btn btn-primary" to="/host/events/new">
          + 등록
        </Link>
      </div>
      {loading && <p className="muted">불러오는 중…</p>}
      {events?.length === 0 && (
        <div className="card">
          <p>아직 등록한 경조사가 없어요.</p>
          <p className="small muted">결혼식·돌잔치처럼 내가 여는 행사를 등록하면 하객용 QR과 링크가 생기고, 하객이 남긴 기록이 모여요.</p>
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
