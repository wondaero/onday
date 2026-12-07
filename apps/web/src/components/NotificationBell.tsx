import { NavLink } from 'react-router';
import { computeReminders, kstDateKey } from '@onday/shared';
import { useQuery } from '../lib/useQuery';
import { loadReminderData } from '../lib/reminders';
import { fetchLinkRequests } from '../pages/LinkRequestsPage';
import { fetchInboxUnread } from './Inbox';

/**
 * 상단 오른쪽 종. 숫자 = 오늘 알림 + 금액 안 적은 다녀온 곳 + 장부 연결 요청 + 안 읽은 받은 소식 (예정된 알림은 세지 않음)
 * 화면을 옮길 때마다 다시 센다.
 */
export function NotificationBell() {
  const today = kstDateKey(new Date());
  const { data: rem } = useQuery(loadReminderData, []);
  const { data: links } = useQuery(fetchLinkRequests, []);
  const { data: inbox } = useQuery(fetchInboxUnread, []);
  const count =
    (rem ? computeReminders(rem.targets, rem.prefs, rem.overrides, today, today).length : 0) +
    (links ?? []).filter((r) => r.status === 'pending').length +
    (inbox ?? 0);

  return (
    <NavLink to="/host/notifications" className="topbar-bell" aria-label={count ? `알림 ${count}건` : '알림'}>
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {count > 0 && <span className="bell-count">{count > 99 ? '99+' : count}</span>}
    </NavLink>
  );
}
