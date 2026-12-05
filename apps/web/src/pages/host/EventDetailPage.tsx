import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import QRCode from 'qrcode';
import { eventTypeLabel, type EventMode, type EventType } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { useEventMode } from '../../lib/theme';
import { appUrl } from '../../lib/url';
import { DEMO_EVENTS } from '../../lib/demo';

interface Detail {
  id: string;
  slug: string;
  type: EventType;
  custom_type: string | null;
  mode: EventMode;
  title: string;
  starts_at: string;
  owner_id: string;
  join_token: string;
  sides: Array<{ code: string; label: string; bank_name: string | null; account_number: string | null }>;
}

/**
 * 행사 상세: 하객 링크 + QR (종이 청첩장용 고해상도 PNG 다운로드)
 * 신랑·신부(혼주)는 청첩장을 따로 찍으므로 측별 QR을 따로 만든다.
 * 측별 QR로 들어오면 그 측 계좌가 바로 보인다. 전체 QR은 모바일 청첩장 등 공용으로 쓴다.
 */
export function EventDetailPage() {
  const { id = '' } = useParams();
  const { data: ev } = useQuery(async (): Promise<Detail | null> => {
    if (!supabase) {
      // 미리보기: 예시 행사
      const d = DEMO_EVENTS.demo!;
      return { id: 'demo', ...d, owner_id: 'demo-owner', join_token: 'demo', sides: d.sides.map((s) => ({ code: s.code, label: s.label, bank_name: s.bank_name, account_number: s.account_number })) };
    }
    const { data } = await supabase.from('events').select('*, event_sides(code, label, bank_name, account_number, sort_order)').eq('id', id).maybeSingle();
    if (!data) return null;
    const sides = [...(data.event_sides as Array<Detail['sides'][number] & { sort_order: number }>)].sort((a, b) => a.sort_order - b.sort_order);
    return { ...(data as Omit<Detail, 'slug' | 'sides'>), slug: data.public_slug as string, sides };
  }, [id]);
  useEventMode(ev?.mode);
  const { session } = useAuth();

  if (!ev) return <p className="page muted">불러오는 중…</p>;
  const allUrl = appUrl(`/e/${ev.slug}`);
  const isOwner = !supabase || ev.owner_id === session?.user.id;

  return (
    <main className="page">
      <span className="badge">{eventTypeLabel(ev.type, ev.custom_type)}</span>
      <h1>{ev.title}</h1>
      <p className="muted">{formatEventDate(ev.starts_at)}</p>
      {!supabase && <p className="notice small">미리보기: 예시 행사입니다. 실제 등록하면 이렇게 QR이 만들어집니다.</p>}
      {!isOwner && <p className="notice small">공동 관리 중인 행사입니다. 행사 정보와 계좌는 함께 고칠 수 있고, 받은 내역은 내가 관리하는 계좌 것만 보여요.</p>}

      <Link className="btn btn-block" to={`/host/events/${ev.id}/edit`} style={{ marginBottom: 'var(--space-4)' }}>
        {isOwner ? '행사 정보·계좌 수정' : '내 계좌 추가·수정'}
      </Link>
      {isOwner && <InviteCard eventId={ev.id} initialToken={ev.join_token} title={ev.title} />}

      <h2>측별 QR (종이 청첩장용)</h2>
      <p className="small muted">각 청첩장에 해당하는 QR을 넣으세요. 찍으면 그 계좌가 바로 보입니다.</p>
      {ev.sides.map((s) => (
        <QrCard
          key={s.code}
          title={`${s.label} QR`}
          sub={[s.bank_name, s.account_number].filter(Boolean).join(' ') || '계좌 미등록'}
          url={appUrl(`/e/${ev.slug}?s=${s.code}`)}
          fileName={`onday-${ev.slug}-${s.label.replace(/\s+/g, '')}.png`}
        />
      ))}

      <h2>공용 링크</h2>
      <p className="small muted">모바일 청첩장이나 단체방에 올릴 때 씁니다. 들어온 분이 누구 측인지 고릅니다.</p>
      <QrCard title="전체 QR" sub="모든 측 계좌 선택" url={allUrl} fileName={`onday-${ev.slug}-all.png`} />

      <div className="stack">
        <Link className="btn btn-primary btn-block" to={`/host/events/${ev.id}/reconcile`}>
          받은 내역 확인하기
        </Link>
        <Link className="btn btn-block" to={`/host/events/${ev.id}/notify`}>
          알릴 사람 고르기
        </Link>
      </div>
    </main>
  );
}

function QrCard({ title, sub, url, fileName }: { title: string; sub: string; url: string; fileName: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // 인쇄용: 1024px, 오류 정정 M, 여백 4모듈 (QR 표준 권장 quiet zone)
    QRCode.toDataURL(url, { width: 1024, margin: 4, errorCorrectionLevel: 'M' }).then(setQr);
  }, [url]);

  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        {qr && <img src={qr} alt={`${title} 코드`} style={{ width: 120, height: 120, flex: 'none', border: '1px solid var(--color-border)', borderRadius: 8 }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{title}</b>
          <div className="small muted">{sub}</div>
          <div className="small" style={{ wordBreak: 'break-all', marginTop: 'var(--space-1)' }}>{url}</div>
        </div>
      </div>
      <div className="row" style={{ marginTop: 'var(--space-3)', flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        {qr && (
          <a className="btn btn-primary" style={btnStyle} href={qr} download={fileName}>
            QR 저장
          </a>
        )}
        <button
          className="btn"
          style={btnStyle}
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? '복사했어요' : '링크 복사'}
        </button>
        <a className="btn btn-ghost" style={{ ...btnStyle, flex: 'none' }} href={url} target="_blank" rel="noopener noreferrer">
          열기
        </a>
      </div>
    </section>
  );
}

const btnStyle = { flex: 1, padding: '0 var(--space-3)', whiteSpace: 'nowrap' } as const;

/**
 * 공동 관리자 초대 (최초 등록자만): 신부·혼주에게 이 링크를 보내면
 * 같은 행사에 참여해 함께 수정한다. 받은 내역은 계좌 관리자별로 따로 본다. 행사를 두 번 등록하지 않게 하는 장치.
 */
function InviteCard({ eventId, initialToken, title }: { eventId: string; initialToken: string; title: string }) {
  const [token, setToken] = useState(initialToken);
  const [copied, setCopied] = useState(false);
  const url = appUrl(`/host/join/${token}`);
  const text = `${title} 공동 관리에 초대합니다. 링크로 참여해 주세요.`;

  async function rotate() {
    if (!supabase) return;
    if (!confirm('새 링크를 만들면 이전 링크로는 참여할 수 없어요. 계속할까요?')) return;
    const { data, error } = await requireSupabase().rpc('rotate_join_token', { p_event_id: eventId });
    if (!error && data) {
      setToken(data as string);
      setCopied(false);
    }
  }

  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>함께 관리할 사람 초대</h2>
      <p className="small muted" style={{ margin: 0 }}>
        신부·혼주에게 이 링크를 보내 주세요. 같은 행사를 따로 등록하지 않고 함께 수정합니다. 받은 내역은 각자 관리하는 계좌 것만 보이고, 내가 대신 등록한 계좌는 수정 화면에서 관리자를 넘겨줄 수 있어요.
      </p>
      <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        {'share' in navigator && (
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => void navigator.share({ title, text, url }).catch(() => {})}>
            초대 링크 보내기
          </button>
        )}
        <button
          className="btn"
          style={{ flex: 1 }}
          onClick={async () => {
            await navigator.clipboard.writeText(`${text}\n${url}`);
            setCopied(true);
          }}
        >
          {copied ? '복사했어요' : '링크 복사'}
        </button>
      </div>
      {supabase && (
        <button className="btn btn-ghost small" onClick={rotate}>
          링크 새로 만들기 (이전 링크 무효)
        </button>
      )}
    </section>
  );
}
