import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { eventTypeLabel, type EventMode, type EventType } from '@onday/shared';
import { requireSupabase, supabase } from '../lib/supabase';
import { usePaged } from '../lib/usePaged';
import { PagedStatus } from './PagedStatus';
import { formatEventDate } from './EventInfo';

export interface InboxItem {
  id: string;
  sent_at: string;
  read_at: string | null;
  sender_name: string;
  event_title: string;
  event_type: EventType;
  event_mode: EventMode;
  custom_type: string | null;
  starts_at: string;
  venue_name: string | null;
  public_slug: string;
  side_code: string | null;
  side_label: string | null;
  saved: boolean;
}

const DEMO: InboxItem[] = [
  {
    id: 'demo-in1', sent_at: new Date(Date.now() - 2 * 3600e3).toISOString(), read_at: null, sender_name: '이지은',
    event_title: '김민수 ♥ 이지은 결혼식', event_type: 'wedding', event_mode: 'celebration', custom_type: null,
    starts_at: '2027-05-01T03:30:00Z', venue_name: '예시웨딩홀 3층 그랜드홀', public_slug: 'demo', side_code: 'br', side_label: '신부', saved: false,
  },
];

/** 받은 알림 안 읽은 수 (종 숫자) */
export async function fetchInboxUnread(): Promise<number> {
  if (!supabase) return 1;
  const { data } = await supabase.rpc('inbox_unread_count');
  return (data as number | null) ?? 0;
}

/**
 * 받은 소식: 연동된 지인이 보낸 경조사 알림 (30건씩).
 * 누르면 그 행사 하객 화면 — 보낸 분이 고른 계좌가 먼저 골라져 있고, 다른 계좌로 바꿀 수 있다.
 * 이 화면을 열면 모두 읽음으로 한다.
 */
export function Inbox() {
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const list = usePaged(
    async (from): Promise<InboxItem[]> => {
      if (!supabase) return from === 0 ? DEMO : [];
      const { data, error } = await supabase.rpc('get_my_inbox', { p_offset: from, p_limit: 30 });
      if (error) throw error;
      return data as InboxItem[];
    },
    [],
  );
  const hasUnread = list.items.some((i) => !i.read_at);
  useEffect(() => {
    if (supabase && hasUnread) void requireSupabase().rpc('mark_inbox_read', { p_id: null });
  }, [hasUnread]);

  async function save(i: InboxItem) {
    if (supabase) {
      const { error } = await requireSupabase().rpc('save_inbox_to_calendar', { p_id: i.id });
      if (error) return alert('달력에 담지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
    setSaved((s) => new Set(s).add(i.id));
  }

  if (!list.busy && !list.failed && list.items.length === 0) return null;
  return (
    <section>
      <h2>받은 소식</h2>
      <ul className="list inbox-list">
        {list.items.map((i) => (
          <li key={i.id} data-mode={i.event_mode} className={i.read_at ? undefined : 'is-unread'}>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}>
              <span className="small muted">
                {i.sender_name}님이 보냈어요 · {eventTypeLabel(i.event_type, i.custom_type)}
              </span>
              <b>{i.event_title}</b>
              <span className="small muted">{[formatEventDate(i.starts_at), i.venue_name].filter(Boolean).join(' · ')}</span>
              <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)', marginTop: 'var(--space-1)' }}>
                <Link className="btn btn-primary" style={{ flex: 1 }} to={`/e/${i.public_slug}${i.side_code ? `?s=${i.side_code}` : ''}`}>
                  {i.side_label ? `보기 · ${i.side_label} 계좌` : '보기'}
                </Link>
                {i.saved || saved.has(i.id) ? (
                  <span className="btn btn-soft" style={{ flex: 1 }} aria-disabled="true">
                    달력에 담김
                  </span>
                ) : (
                  <button type="button" className="btn" style={{ flex: 1 }} onClick={() => void save(i)}>
                    달력에 담기
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
        <li ref={list.endRef} aria-hidden="true" className="list-end" />
      </ul>
      <PagedStatus busy={list.busy} failed={list.failed} retry={list.retry} />
    </section>
  );
}
