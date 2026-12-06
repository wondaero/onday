import { detailLinkLabel, eventTypeLabel, type PublicEvent } from '@onday/shared';

const dateFmt = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Seoul',
});

export function formatEventDate(iso: string): string {
  return dateFmt.format(new Date(iso));
}

/** 행사 기본 정보 카드 (하객 페이지, 알림 받는 사람 화면 공용) */
export function EventInfo({ event }: { event: PublicEvent }) {
  const mapHref =
    event.map_url ??
    (event.venue_address ? `https://map.naver.com/p/search/${encodeURIComponent(event.venue_address)}` : null);
  return (
    <header className="card event-info">
      <p className="muted small" style={{ marginBottom: 'var(--space-1)' }}>
        {eventTypeLabel(event.type, event.custom_type)}
      </p>
      <h1>{event.title}</h1>
      <p>{formatEventDate(event.starts_at)}</p>
      {(event.venue_name || event.venue_address) && (
        <p>
          {event.venue_name}
          {event.venue_address && <span className="muted small"> · {event.venue_address}</span>}
        </p>
      )}
      {(event.detail_url || mapHref) && (
        <div className="event-info-actions">
          {event.detail_url && (
            <a className="btn" href={event.detail_url} target="_blank" rel="noopener noreferrer">
              {detailLinkLabel(event.type)}
            </a>
          )}
          {mapHref && (
            <a className="btn" href={mapHref} target="_blank" rel="noopener noreferrer">
              지도 보기
            </a>
          )}
        </div>
      )}
    </header>
  );
}
