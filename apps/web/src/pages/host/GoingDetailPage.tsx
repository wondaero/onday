import { Link, useNavigate, useParams } from 'react-router';
import { kstDateKey, type CalendarItem } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useEventMode } from '../../lib/theme';
import { formatEventDate } from '../../components/EventInfo';
import { ReminderButton } from '../../components/ReminderCard';
import { DEMO_FOLLOWUPS } from '../../lib/demo';
import { LOCAL } from '../../lib/mode';
import { localDb, removeLocalItem } from '../../lib/local';
import { LEDGER_COLS, demoCalendarItem, giftLine, itemTitle, type LedgerLite } from './CalendarPage';

const dayFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', timeZone: 'Asia/Seoul' });

/**
 * 지인 경조사 상세 (/host/calendar/:id): 날짜·장소·메모, 보낸 마음, 온데이 초대장, 삭제.
 * 오른쪽 위 '알림 설정'은 내 경조사 상세와 같은 바텀시트.
 * 불러오기: 일정 1행 + 이어진 장부 1행(필요한 열만).
 */
export function GoingDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data } = useQuery(async (): Promise<{ item: CalendarItem; ledger: LedgerLite | null } | null> => {
    if (!supabase && LOCAL) {
      const item = localDb.items.find((x) => x.id === id);
      if (!item) return null;
      const l = item.ledger_entry_id ? localDb.ledger.find((x) => x.id === item.ledger_entry_id) : undefined;
      return { item, ledger: l ?? null };
    }
    if (!supabase) {
      const item = demoCalendarItem(id) ?? DEMO_FOLLOWUPS.find((x) => x.id === id) ?? null;
      return item ? { item, ledger: null } : null;
    }
    const { data: item } = await supabase.from('calendar_items').select('*').eq('id', id).maybeSingle();
    if (!item) return null;
    const c = item as CalendarItem;
    const ledger = c.ledger_entry_id ? (await supabase.from('ledger_entries').select(LEDGER_COLS).eq('id', c.ledger_entry_id).maybeSingle()).data : null;
    return { item: c, ledger: (ledger as LedgerLite | null) ?? null };
  }, [id]);
  useEventMode(data?.item.mode);

  if (data === undefined) return <p className="page muted">불러오는 중…</p>;
  if (data === null)
    return (
      <main className="page">
        <h1>일정을 찾을 수 없어요</h1>
        <Link to="/host/events?view=going">지인 경조사 목록으로</Link>
      </main>
    );

  const { item, ledger } = data;
  const title = itemTitle(item, ledger);
  const date = kstDateKey(item.starts_at);
  const past = date <= kstDateKey(new Date());
  const info = [item.venue_name, item.memo].filter(Boolean).join(' · ');

  async function remove() {
    if (!confirm(`'${title}' 일정을 지울까요?`)) return;
    if (supabase) {
      const { error } = await requireSupabase().from('calendar_items').delete().eq('id', item.id);
      if (error) return alert('지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    } else if (LOCAL) removeLocalItem(item.id);
    else alert('예시 화면이라 지워지지 않아요.');
    navigate(-1);
  }

  return (
    <main className="page">
      <div className="detail-head">
        <span className="badge">지인 경조사</span>
        <ReminderButton target={{ kind: 'item', id: item.id, title, date, eventType: item.event_type }} />
      </div>
      <h1>{title}</h1>
      {item.host_deleted_at && <p className="host-deleted">주최 측이 삭제한 행사</p>}
      <p className="muted">{item.all_day ? dayFmt.format(new Date(item.starts_at)) : formatEventDate(item.starts_at)}</p>
      {info && <p>{info}</p>}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>보낸 마음</h2>
        {ledger ? (
          <>
            <p style={{ margin: 0 }}>{giftLine(ledger)}</p>
            <Link className="btn btn-block" to={`/host/records/${ledger.id}`} style={{ marginTop: 'var(--space-3)' }}>
              기록 보기·고치기
            </Link>
          </>
        ) : (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              {past ? '아직 적지 않았어요.' : '미리 보내거나 다녀온 뒤 적어 두세요.'}
            </p>
            <Link className="btn btn-primary btn-block" to={`/host/records/new?item=${item.id}`} style={{ marginTop: 'var(--space-3)' }}>
              마음 기록하기
            </Link>
          </>
        )}
      </section>

      {item.event_slug && !item.host_deleted_at && (
        <Link className="btn btn-block" to={`/e/${item.event_slug}`} style={{ marginBottom: 'var(--space-3)' }}>
          온데이 초대장 보기
        </Link>
      )}
      <button type="button" className="btn btn-ghost btn-danger btn-block" onClick={() => void remove()}>
        이 일정 지우기
      </button>
    </main>
  );
}
