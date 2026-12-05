import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import QRCode from 'qrcode';
import { eventTypeLabel, type OndayEvent } from '@onday/shared';
import { supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { useEventMode } from '../../lib/theme';
import { appUrl } from '../../lib/url';

/** 행사 상세: 하객 링크 + QR (종이 청첩장용 고해상도 PNG 다운로드) */
export function EventDetailPage() {
  const { id = '' } = useParams();
  const { data: ev } = useQuery(async () => {
    if (!supabase) return null;
    const { data } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
    return data as OndayEvent | null;
  }, [id]);

  useEventMode(ev?.mode);
  const guestUrl = ev ? appUrl(`/e/${ev.public_slug}`) : '';
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!guestUrl) return;
    // 인쇄용: 1024px, 오류 정정 M, 여백 4모듈 (QR 표준 권장 quiet zone)
    QRCode.toDataURL(guestUrl, { width: 1024, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#FFFFFF' } }).then(setQr);
  }, [guestUrl]);

  if (!ev) return <p className="page muted">{supabase ? '불러오는 중…' : 'Supabase 미연결'}</p>;

  return (
    <main className="page">
      <span className="badge">{eventTypeLabel(ev.type, ev.custom_type)}</span>
      <h1>{ev.title}</h1>
      <p className="muted">{formatEventDate(ev.starts_at)}</p>

      <section className="card stack">
        <h2>{ev.mode === 'condolence' ? '조문객' : '하객'} 링크</h2>
        <p style={{ wordBreak: 'break-all' }}>{guestUrl}</p>
        <button
          className="btn btn-block"
          onClick={async () => {
            await navigator.clipboard.writeText(guestUrl);
            setCopied(true);
          }}
        >
          {copied ? '복사했어요' : '링크 복사'}
        </button>
        {qr && (
          <>
            <img src={qr} alt="하객 링크 QR 코드" style={{ width: '100%', maxWidth: 280, alignSelf: 'center', display: 'block', margin: '0 auto' }} />
            <a className="btn btn-primary btn-block" href={qr} download={`onday-${ev.public_slug}-qr.png`}>
              QR 이미지 저장 (인쇄용)
            </a>
          </>
        )}
      </section>

      <div className="stack">
        <Link className="btn btn-primary btn-block" to={`/host/events/${ev.id}/reconcile`}>
          받은 내역 확인하기
        </Link>
        <Link className="btn btn-block" to={`/host/events/${ev.id}/notify`}>
          알릴 사람 고르기
        </Link>
        <a className="btn btn-block" href={guestUrl} target="_blank" rel="noopener noreferrer">
          하객 화면 미리 보기
        </a>
      </div>
    </main>
  );
}
