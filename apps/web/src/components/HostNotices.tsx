import { useState } from 'react';
import { Link } from 'react-router';
import { computeReminders, kstDateKey } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { loadReminderData } from '../lib/reminders';
import { useQuery } from '../lib/useQuery';
import { fetchLinkRequests } from '../pages/LinkRequestsPage';
import { FOLLOWUPS_ID, type FollowupsState } from './GiftFollowups';

interface NoticeItem {
  key: string;
  text: string;
  /** 앱 안 이동 경로. 없으면 아래 '다녀오신 곳' 카드로 내려간다 */
  to?: string;
  scrollTo?: string;
}

/**
 * 첫 화면(달력) 위 알림을 한 상자로 합친다.
 * 1건이면 그대로, 여러 건이면 "가장 최근 것 외 N건". 누르면 펼쳐서 각 줄을 누르면 상세로.
 * 순서: 오늘 알림 → 다녀온 곳(최근 행사부터) → 나를 장부에 적어 둔 분 → 전화번호 등록
 */
export function HostNotices({ followups }: { followups: FollowupsState }) {
  const { profile } = useAuth();
  const { data: linkReqs } = useQuery(fetchLinkRequests, []);
  const { data: rem } = useQuery(loadReminderData, []);
  const [open, setOpen] = useState(false);
  const today = kstDateKey(new Date());
  const todays = rem ? computeReminders(rem.targets, rem.prefs, rem.overrides, today, today) : [];
  const pendingLinks = (linkReqs ?? []).filter((r) => r.status === 'pending').length;

  const items: NoticeItem[] = [
    ...todays.map((r) => ({ key: `r:${r.key}`, text: r.label, to: '/host/notifications' })),
    ...[...followups.items]
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
      .map((c) => ({ key: `f:${c.id}`, text: `${c.title} · 얼마 하셨어요?`, scrollTo: `followup-${c.id}` })),
    ...(pendingLinks > 0 ? [{ key: 'links', text: `회원님을 장부에 적어 둔 분 ${pendingLinks}명 · 아는 분인지 확인`, to: '/me/links' }] : []),
    ...(profile && !profile.phone_verified ? [{ key: 'phone', text: '전화번호 등록하면 지인 기록이 이어져요', to: '/phone' }] : []),
  ];
  if (!items.length) return null;

  const go = (it: NoticeItem) => {
    const el = document.getElementById(it.scrollTo ?? FOLLOWUPS_ID);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const Row = ({ it }: { it: NoticeItem }) =>
    it.to ? (
      <Link className="notice-row" to={it.to}>
        <span>{it.text}</span>
        <span aria-hidden="true">›</span>
      </Link>
    ) : (
      <button type="button" className="notice-row" onClick={() => go(it)}>
        <span>{it.text}</span>
        <span aria-hidden="true">↓</span>
      </button>
    );

  if (items.length === 1) {
    return (
      <div className="notice notice-box">
        <Row it={items[0]!} />
      </div>
    );
  }

  const first = items[0]!;
  return (
    <div className="notice notice-box">
      <button type="button" className="notice-row" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>
          {open ? (
            <>
              알림 <b>{items.length}건</b>
            </>
          ) : (
            <>
              {first.text} <b>외 {items.length - 1}건</b>
            </>
          )}
        </span>
        <span aria-hidden="true">{open ? '접기' : '›'}</span>
      </button>
      {open && (
        <ul className="notice-list">
          {items.map((it) => (
            <li key={it.key}>
              <Row it={it} />
            </li>
          ))}
          <li>
            <Link className="notice-row" to="/host/notifications">
              <b>알림 전체 보기</b>
              <span aria-hidden="true">›</span>
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
