import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { TERMS, addDays, computeReminders, kstDateKey, type Reminder } from '@onday/shared';
import { useQuery } from '../../lib/useQuery';
import { loadReminderData } from '../../lib/reminders';
import { fetchLinkRequests } from '../LinkRequestsPage';
import { FollowupCard, useFollowups } from '../../components/GiftFollowups';
import { Sheet } from '../../components/Sheet';
import type { CalendarItem } from '@onday/shared';

const PAST_DAYS = 14;
const AHEAD_DAYS = 60;

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

/** 알림 목록: 오늘 · 다가오는 알림(60일) · 지난 알림(14일) */
export function NotificationsPage() {
  const { data } = useQuery(loadReminderData, []);
  const { data: links } = useQuery(fetchLinkRequests, []);
  // 마음 기록이 없는 지난 지인 경조사 → 그 일정의 가장 최근 알림 한 줄에만 '축의금 적기·부의금 적기' 배지 (무엇이 비었는지 + 할 일), 그 줄을 누르면 기록 창
  const followups = useFollowups();
  const [recording, setRecording] = useState<CalendarItem | null>(null);
  const pendingLinks = (links ?? []).filter((r) => r.status === 'pending').length;
  const today = kstDateKey(new Date());

  const all = useMemo(
    () => (data ? computeReminders(data.targets, data.prefs, data.overrides, addDays(today, -PAST_DAYS), addDays(today, AHEAD_DAYS)) : []),
    [data, today],
  );
  const missing = useMemo(() => {
    const byItem = new Map(followups.items.map((c) => [c.id, c]));
    const latest = new Map<string, Reminder>();
    for (const r of all) {
      if (r.target.kind !== 'item' || !byItem.has(r.target.id) || r.fireDate > today) continue;
      const cur = latest.get(r.target.id);
      if (!cur || r.fireDate > cur.fireDate) latest.set(r.target.id, r);
    }
    return new Map([...latest.values()].map((r) => [r.key, byItem.get(r.target.id)!]));
  }, [all, followups.items, today]);
  const onGift = (r: Reminder) => {
    const item = missing.get(r.key);
    return item ? () => setRecording(item) : undefined;
  };

  if (!data) return <p className="page muted">불러오는 중…</p>;
  const todays = all.filter((r) => r.fireDate === today);
  const upcoming = all.filter((r) => r.fireDate > today);
  const past = all.filter((r) => r.fireDate < today).reverse();

  return (
    <main className="page">
      <div className="page-head">
        <h1>알림</h1>
        <Link className="btn" to="/host/notifications/settings">
          알림 설정
        </Link>
      </div>

      {pendingLinks > 0 && (
        <div className="notice notice-box">
          <Link className="notice-row" to="/me/links">
            <span>
              회원님을 장부에 적어 둔 분이 <b>{pendingLinks}명</b> 있어요. 아는 분인지 확인해 주세요
            </span>
            <span aria-hidden="true">›</span>
          </Link>
        </div>
      )}
      <Group title="오늘" list={todays} empty="오늘 알림은 없어요." onGift={onGift} />
      <Group title={`다가오는 알림 · ${AHEAD_DAYS}일`} list={upcoming} empty="다가오는 알림이 없어요." onGift={onGift} />
      {past.length > 0 && <Group title="지난 알림 · 2주" list={past} muted onGift={onGift} />}
      {recording && (
        <Sheet title="마음 기록" onClose={() => setRecording(null)}>
          <FollowupCard
            item={recording}
            onDone={() => {
              followups.done(recording.id);
              setRecording(null);
            }}
          />
        </Sheet>
      )}

      <p className="small muted" style={{ marginTop: 'var(--space-5)' }}>
        내 경조사와 달력에 적어 둔 일정을 기준으로 알려 드려요. 휴대폰 알림(푸시)은 서버 연결 뒤에 켜져요.
      </p>
    </main>
  );
}

function Group({ title, list, empty, muted, onGift }: { title: string; list: Reminder[]; empty?: string; muted?: boolean; onGift: (r: Reminder) => (() => void) | undefined }) {
  return (
    <section>
      <h2>{title}</h2>
      {list.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className={`list reminder-list${muted ? ' is-past' : ''}`}>
          {list.map((r) => (
            <li key={r.key} data-mode={r.target.mode}>
              <ReminderRow r={r} onOpen={onGift(r)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** onOpen이 있으면(마음 기록 없음) 줄 전체가 기록 창을 여는 버튼 */
function ReminderRow({ r, onOpen }: { r: Reminder; onOpen?: () => void }) {
  const body = (
    <>
      <span className="reminder-date">{md(r.fireDate)}</span>
      <span className="reminder-body">
        <span className="row-title">
          <b>{r.target.title}</b>
          {r.type === 'annual' && <span className="badge">매년</span>}
          {onOpen && <span className="badge badge-muted">{TERMS[r.target.mode].money} 적기</span>}
        </span>
        <span className="small muted">
          {r.type === 'annual' ? `${md(r.onDate)} ${r.target.eventType === 'funeral' ? '기일' : '기념일'}` : `${md(r.onDate)} 행사`} ·{' '}
          {r.label.split(' · ').slice(1).join(' · ')}
        </span>
      </span>
      {(onOpen || r.target.to) && (
        <span className="row-chevron" aria-hidden="true">
          ›
        </span>
      )}
    </>
  );
  if (onOpen)
    return (
      <button type="button" className="reminder-row reminder-row-btn" onClick={onOpen}>
        {body}
      </button>
    );
  return r.target.to ? (
    <Link className="reminder-row" to={r.target.to}>
      {body}
    </Link>
  ) : (
    <div className="reminder-row">{body}</div>
  );
}
