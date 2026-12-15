import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { labeledQrPng, qrDataUrl, qrPng, savePng } from '../../lib/qrImage';
import { eventTypeLabel, formatWon, kstDateKey, type EventMode, type EventType, type LedgerEntry } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { formatEventDate } from '../../components/EventInfo';
import { useEventMode } from '../../lib/theme';
import { appUrl } from '../../lib/url';
import { KakaoShareButton } from '../../components/KakaoShareButton';
import { DEMO_EVENTS, DEMO_RECEIVED } from '../../lib/demo';
import { LedgerSheetTools } from '../../components/LedgerSheetTools';
import type { RecordEvent } from '../../components/EntryForm';
import { ReminderButton } from '../../components/ReminderCard';
import { usePaged } from '../../lib/usePaged';
import { useDebounced } from '../../lib/useDebounced';
import { PagedStatus } from '../../components/PagedStatus';
import { PHOTO_BUCKET, photoUrl, shrinkImage } from '../../lib/photo';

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
  cover_photo_path: string | null;
  thanks_message: string | null;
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
      return { id: 'demo', ...d, owner_id: 'demo-owner', join_token: 'demo', cover_photo_path: null, thanks_message: null, sides: d.sides.map((s) => ({ code: s.code, label: s.label, bank_name: s.bank_name, account_number: s.account_number })) };
    }
    const { data } = await supabase.from('events').select('*, event_sides(code, label, bank_name, account_number, sort_order)').eq('id', id).maybeSingle();
    if (!data) return null;
    const sides = [...(data.event_sides as Array<Detail['sides'][number] & { sort_order: number }>)].sort((a, b) => a.sort_order - b.sort_order);
    return { ...(data as Omit<Detail, 'slug' | 'sides'>), slug: data.public_slug as string, sides };
  }, [id]);
  useEventMode(ev?.mode);
  const { session } = useAuth();
  const [sideCode, setSideCode] = useState<string | null>(null); // QR·링크: 기본 공용, 측을 고르면 그 측 것만

  if (!ev) return <p className="page muted">불러오는 중…</p>;
  const allUrl = appUrl(`/e/${ev.slug}`);
  const side = ev.sides.find((s) => s.code === sideCode) ?? null; // 없으면 공용
  const shareUrl = side ? appUrl(`/e/${ev.slug}?s=${side.code}`) : allUrl;
  const isOwner = !supabase || ev.owner_id === session?.user.id;
  const started = Date.parse(ev.starts_at) <= Date.now();
  const photo = ev.mode === 'celebration' && <CoverPhotoCard ev={ev} started={started} />;
  const reminderTarget = { kind: 'event' as const, id: ev.id, title: ev.title, date: kstDateKey(ev.starts_at), eventType: ev.type };
  const recordEvent: RecordEvent = { id: ev.id, type: ev.type, date: kstDateKey(ev.starts_at), title: ev.title };
  // 계좌가 하나도 없으면 기록용(지난 행사): 하객 링크·QR 없이 받은 기록만
  if (ev.sides.length === 0)
    return (
      <main className="page">
        <div className="detail-head">
          <span>
            <span className="badge">{eventTypeLabel(ev.type, ev.custom_type)}</span> <span className="badge badge-muted">기록용</span>
          </span>
          <ReminderButton target={reminderTarget} />
        </div>
        <h1>{ev.title}</h1>
        <p className="muted">{formatEventDate(ev.starts_at)}</p>
        <ReceivedSection event={recordEvent} />
        <Link className="btn btn-ghost btn-block" to={`/host/events/${ev.id}/edit`} style={{ marginTop: 'var(--space-5)' }}>
          행사 정보 수정
        </Link>
      </main>
    );

  return (
    <main className="page">
      <div className="detail-head">
        <span className="badge">{eventTypeLabel(ev.type, ev.custom_type)}</span>
        <ReminderButton target={reminderTarget} />
      </div>
      <h1>{ev.title}</h1>
      <p className="muted">{formatEventDate(ev.starts_at)}</p>
      {!supabase && <p className="notice small">미리보기: 예시 행사입니다. 실제 등록하면 이렇게 QR이 만들어집니다.</p>}
      {!isOwner && <p className="notice small">공동 관리 중인 행사입니다. 최초 등록자가 정한 권한만큼 고칠 수 있고, 받은 내역은 내가 관리하는 계좌 것만 보여요.</p>}
      {isOwner && <PendingBanner eventId={ev.id} />}

      <Link className="btn btn-block" to={`/host/events/${ev.id}/edit`} style={{ marginBottom: 'var(--space-4)' }}>
        {isOwner ? '행사 정보·계좌 수정' : '내 계좌 추가·수정'}
      </Link>
      {isOwner && <InviteCard eventId={ev.id} initialToken={ev.join_token} title={ev.title} />}

      {started && photo}

      <h2>QR · 링크</h2>
      <p className="small muted">
        {side
          ? '종이 청첩장에는 측별 QR을 넣으세요. 찍으면 그 측 계좌가 바로 보입니다.'
          : '모바일 청첩장이나 단체방에 올릴 때 씁니다. 들어온 분이 누구 측인지 고릅니다. 종이 청첩장에는 측별 QR을 넣으세요.'}
      </p>
      <select className="input events-filter" aria-label="어느 QR·링크" value={side?.code ?? ''} onChange={(e) => setSideCode(e.target.value || null)}>
        <option value="">공용 · 모든 측 계좌 선택</option>
        {ev.sides.map((s) => (
          <option key={s.code} value={s.code}>
            {s.label} QR{s.bank_name || s.account_number ? ` · ${[s.bank_name, s.account_number].filter(Boolean).join(' ')}` : ''}
          </option>
        ))}
      </select>
      <KakaoShareButton
        className="btn btn-block"
        style={{ marginBottom: 'var(--space-3)' }}
        title={ev.title}
        description={formatEventDate(ev.starts_at)}
        imageUrl={started && ev.cover_photo_path ? (photoUrl(ev.cover_photo_path) ?? undefined) : undefined}
        url={shareUrl}
        buttonTitle="자세히 보기"
      />
      {side ? (
        <QrCard
          key={side.code}
          title={`${side.label} QR`}
          sub={[side.bank_name, side.account_number].filter(Boolean).join(' ') || '계좌 미등록'}
          url={shareUrl}
          // 파일 이름은 영문만: 한글 이름은 일부 브라우저에서 'download'로 바뀐다
          fileName={`onday-${ev.slug}-${side.code}.png`}
          eventTitle={ev.title}
          caption={`${side.label} 측 마음 전하실 곳`}
        />
      ) : (
        <QrCard key="all" title="공용 QR" sub="모든 측 계좌 선택" url={allUrl} fileName={`onday-${ev.slug}-all.png`} eventTitle={ev.title} caption="마음 전하실 곳" />
      )}

      <div className="stack">
        <Link className="btn btn-primary btn-block" to={`/host/events/${ev.id}/reconcile`}>
          받은 내역 확인하기
        </Link>
        <Link className="btn btn-block" to={`/host/events/${ev.id}/notify`}>
          알릴 사람 고르기
        </Link>
      </div>
      <ReceivedSection event={recordEvent} />
      {!started && photo}
    </main>
  );
}

/**
 * 이 내 경조사에서 받은 기록 (내 장부). 한 명씩 적기 · 하객 명단 엑셀 올리기.
 * 온데이 하객 신고는 확인하면 여기에 자동으로 들어온다.
 * 합계는 보여 주지 않는다 (행사 전체 합계를 만들지 않는 원칙). 공동 관리자의 기록은 그분 장부에만 있다.
 * 감사 인사: 사람마다 '인사' 체크 (thanked_at), '인사 안 한 분만' 보기와 남은 인원.
 * 불러오기: 이 행사 기록만 (event_id 인덱스).
 */
function ReceivedSection({ event }: { event: RecordEvent }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const [onlyLeft, setOnlyLeft] = useState(false); // 감사 인사 안 한 분만
  // 'N명'과 '인사 남은 N명'은 찾기 전 첫 쪽 요청 때 같이 센다 (event_id 인덱스)
  const [total, setTotal] = useState<number>();
  const [left, setLeft] = useState<number>();
  const [saveError, setSaveError] = useState(false);
  // 목록은 30건씩 (큰 결혼식은 수백 건). 찾기도 서버에서 (이름·관계·메모)
  const list = usePaged(
    async (from): Promise<LedgerEntry[]> => {
      const term = searchTerm(dq);
      if (!supabase) {
        const all = DEMO_RECEIVED.filter((e) => (!term || `${e.counterpart_name} ${e.group_label ?? ''} ${e.memo ?? ''}`.includes(term)) && (!onlyLeft || !e.thanked_at));
        if (from === 0 && !term) {
          setTotal(DEMO_RECEIVED.length);
          setLeft(DEMO_RECEIVED.filter((e) => !e.thanked_at).length);
        }
        return all.slice(from, from + 30);
      }
      const withCount = from === 0 && !term && !onlyLeft;
      let query = supabase
        .from('ledger_entries')
        .select('*', withCount ? { count: 'exact' } : undefined)
        .eq('event_id', event.id)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + 29);
      if (term) query = query.or(`counterpart_name.ilike.*${term}*,group_label.ilike.*${term}*,memo.ilike.*${term}*`);
      if (onlyLeft) query = query.is('thanked_at', null);
      const [{ data, error, count }, leftRes] = await Promise.all([
        query,
        from === 0 && !term
          ? supabase.from('ledger_entries').select('id', { count: 'exact', head: true }).eq('event_id', event.id).is('thanked_at', null)
          : Promise.resolve(null),
      ]);
      if (error) throw error;
      if (withCount) setTotal(count ?? 0);
      if (leftRes && !leftRes.error) setLeft(leftRes.count ?? 0);
      return data as LedgerEntry[];
    },
    [event.id, dq, onlyLeft],
  );
  const refresh = () => list.reset(); // 다시 받으면 'N명'도 같이 바뀐다

  /** 감사 인사 했음 ↔ 아직: 화면을 먼저 바꾸고 저장, 실패하면 되돌린다 */
  async function toggleThanks(e: LedgerEntry) {
    const next = e.thanked_at ? null : new Date().toISOString();
    const apply = (v: string | null) => {
      list.setItems((items) => (onlyLeft && v ? items.filter((x) => x.id !== e.id) : items.map((x) => (x.id === e.id ? { ...x, thanked_at: v } : x))));
      setLeft((n) => (n === undefined ? n : n + (v ? -1 : 1)));
    };
    setSaveError(false);
    apply(next);
    if (!supabase) {
      const d = DEMO_RECEIVED.find((x) => x.id === e.id);
      if (d) d.thanked_at = next;
      return;
    }
    const { error } = await supabase.from('ledger_entries').update({ thanked_at: next }).eq('id', e.id);
    if (error) {
      apply(e.thanked_at ?? null);
      if (onlyLeft && next) list.reset();
      setSaveError(true);
    }
  }

  return (
    <section className="received">
      <h2>
        받은 마음 {total !== undefined && <span className="muted small">{total}명</span>}
      </h2>
      <p className="small muted">내 장부에만 남아요. 공동 관리자에게는 보이지 않아요.</p>
      <Link className="btn btn-primary btn-block" to={`/host/records/new?event=${event.id}`} style={{ marginBottom: 'var(--space-2)' }}>
        + 한 명 기록
      </Link>
      <LedgerSheetTools event={event} onImported={refresh} />
      {!!total && (
        <div className="thanks-bar">
          <span className="small">
            감사 인사 {left === 0 ? <b className="status-ok">모두 마쳤어요</b> : left !== undefined && <><b>{left}명</b> 남았어요</>}
          </span>
          <button type="button" className="chip chip-sm" aria-pressed={onlyLeft} onClick={() => setOnlyLeft((v) => !v)}>
            인사 안 한 분만
          </button>
        </div>
      )}
      {(total ?? 0) > 10 && <input className="input" type="search" placeholder="이름·관계·메모로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />}
      {saveError && <p role="alert" className="small" style={{ color: 'var(--danger)' }}>감사 인사 표시를 저장하지 못했어요. 다시 눌러 주세요.</p>}
      {total === 0 && <p className="muted">아직 받은 마음이 없어요.</p>}
      {!!total && !list.busy && !list.failed && list.items.length === 0 && <p className="muted">{onlyLeft && !dq ? '모든 분께 인사를 마쳤어요.' : '찾는 분이 없어요.'}</p>}
      <ul className="list">
        {list.items.map((e) => (
          <li key={e.id}>
            <Link className="row-main" to={`/host/records/${e.id}`} aria-label={`${e.counterpart_name} 기록 고치기`}>
              <span className="row-title">
                <b>{e.counterpart_name}</b>
                {e.group_label && <span className="badge">{e.group_label}</span>}
                {e.needs_check && <span className="badge badge-warn">확인 필요</span>}
              </span>
              <span className="small">{e.amount != null ? formatWon(e.amount) : (e.gift_note ?? '금액 모름')}</span>
              {e.memo && <span className="small muted">{e.memo}</span>}
            </Link>
            <button
              type="button"
              className="thanks-toggle"
              aria-pressed={!!e.thanked_at}
              aria-label={`${e.counterpart_name}님께 감사 인사 ${e.thanked_at ? '함 (누르면 취소)' : '안 함 (누르면 했음으로)'}`}
              onClick={() => void toggleThanks(e)}
            >
              <span className="thanks-box" aria-hidden="true">{e.thanked_at ? '✓' : ''}</span>
              <span className="thanks-label">인사</span>
            </button>
          </li>
        ))}
        <li ref={list.endRef} aria-hidden="true" className="list-end" />
      </ul>
      <PagedStatus busy={list.busy} failed={list.failed} retry={list.retry} />
    </section>
  );
}

/** 서버 찾기(or + ilike)에 넣을 말: 필터 문법·와일드카드로 읽히는 글자는 뺀다 */
const searchTerm = (s: string) => s.replace(/[,()"\\*%_.:]/g, ' ').trim();

function QrCard({ title, sub, url, fileName, eventTitle, caption }: { title: string; sub: string; url: string; fileName: string; eventTitle: string; caption: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void qrDataUrl(url).then(setQr);
  }, [url]);

  async function save(labeled: boolean) {
    setBusy(true);
    try {
      const blob = labeled ? await labeledQrPng(url, eventTitle, caption) : await qrPng(url);
      await savePng(blob, labeled ? fileName.replace(/\.png$/, '-card.png') : fileName);
    } catch {
      alert('QR 이미지를 만들지 못했어요. 다시 시도해 주세요.');
    }
    setBusy(false);
  }

  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        {qr && <img src={qr} alt={`${title} 코드`} className="qr-thumb" />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{title}</b>
          <div className="small muted">{sub}</div>
          <div className="small" style={{ wordBreak: 'break-all', marginTop: 'var(--space-1)' }}>{url}</div>
        </div>
      </div>
      <div className="row" style={{ marginTop: 'var(--space-3)', flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <button type="button" className="btn btn-soft" style={btnStyle} disabled={busy} onClick={() => void save(false)}>
          QR 저장
        </button>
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
        {'share' in navigator && (
          <button type="button" className="btn" style={btnStyle} onClick={() => void navigator.share({ title: eventTitle, text: caption, url }).catch(() => {})}>
            공유하기
          </button>
        )}
      </div>
      <div className="row" style={{ marginTop: 'var(--space-2)', flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <button type="button" className="btn btn-ghost" style={btnStyle} disabled={busy} onClick={() => void save(true)}>
          안내 문구 넣어 저장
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
/** 최초 등록자에게: 참여 요청이 와 있으면 수정 화면으로 안내 */
function PendingBanner({ eventId }: { eventId: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!supabase) return setN(1);
    void requireSupabase()
      .rpc('get_event_members', { p_event_id: eventId })
      .then(({ data }) => setN(((data ?? []) as Array<{ status: string }>).filter((m) => m.status === 'pending').length));
  }, [eventId]);
  if (!n) return null;
  return (
    <Link className="notice small" to={`/host/events/${eventId}/edit`} style={{ display: 'block' }}>
      <b>참여 요청 {n}건</b>이 있어요. 아는 분인지 확인하고 수락해 주세요 →
    </Link>
  );
}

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
        신부·혼주에게 이 링크를 보내 주세요. 링크를 연 사람은 <b>참여 요청</b>만 할 수 있고, 내가 수락하면서 권한을 정해요. 링크가 다른 곳에 퍼져도 모르는 사람은 들어올 수 없어요. 링크는 만든 뒤 7일 동안 쓸 수 있어요.
      </p>
      <KakaoShareButton className="btn btn-block" title={`${title} 공동 관리 초대`} description="링크로 참여해 함께 관리해 주세요." url={url} buttonTitle="참여하기" />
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

/**
 * 대표 사진 1장 + 감사 인사. 행사가 끝나면 하객 페이지 맨 위에 보인다.
 * 구성원 누구나 올리고 바꿀 수 있다. 새로 올리면 이전 사진은 지운다 (대표 1장).
 */
function CoverPhotoCard({ ev, started }: { ev: Detail; started: boolean }) {
  const [path, setPath] = useState(ev.cover_photo_path);
  const [preview, setPreview] = useState<string | null>(null);
  const [thanks, setThanks] = useState(ev.thanks_message ?? '');
  const [savedThanks, setSavedThanks] = useState(ev.thanks_message ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const src = preview ?? photoUrl(path);

  async function upload(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      const blob = await shrinkImage(file);
      if (!supabase) {
        setPreview(URL.createObjectURL(blob));
        setMsg('예시 화면이라 저장되지 않아요.');
        return;
      }
      const sb = requireSupabase();
      const next = `${ev.id}/${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from(PHOTO_BUCKET).upload(next, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const { error } = await sb.from('events').update({ cover_photo_path: next }).eq('id', ev.id);
      if (error) {
        await sb.storage.from(PHOTO_BUCKET).remove([next]);
        throw error;
      }
      if (path) await sb.storage.from(PHOTO_BUCKET).remove([path]); // 이전 대표 사진 정리
      setPath(next);
      setPreview(null);
      setMsg('올렸어요.');
    } catch {
      setMsg('사진을 올리지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    if (!confirm('대표 사진을 지울까요?')) return;
    if (supabase && path) {
      const sb = requireSupabase();
      await sb.from('events').update({ cover_photo_path: null }).eq('id', ev.id);
      await sb.storage.from(PHOTO_BUCKET).remove([path]);
    }
    setPath(null);
    setPreview(null);
  }

  async function saveThanks() {
    if (!supabase) return setMsg('예시 화면이라 저장되지 않아요.');
    const { error } = await requireSupabase().from('events').update({ thanks_message: thanks.trim() || null }).eq('id', ev.id);
    if (error) return setMsg('감사 인사를 저장하지 못했습니다.');
    setSavedThanks(thanks);
    setMsg('저장했어요.');
  }

  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>대표 사진 · 감사 인사</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {started ? '하객 페이지 맨 위에 보이고 있어요.' : '행사가 끝나면 하객 페이지 맨 위에 보여요. 그 전에는 하객에게 보이지 않아요.'} 사진은 1장만 둘 수 있어요.
      </p>
      {src && <img src={src} alt="대표 사진" style={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 8 }} />}
      <label className="btn btn-primary btn-block" style={{ cursor: busy ? 'wait' : 'pointer' }}>
        {busy ? '올리는 중…' : src ? '사진 바꾸기' : '사진 올리기'}
        <input
          type="file"
          accept="image/*"
          hidden
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
      </label>
      {src && (
        <button type="button" className="btn btn-ghost" onClick={removePhoto}>
          사진 지우기
        </button>
      )}
      <label className="field" style={{ margin: 0 }}>
        <span>감사 인사 (선택, 300자)</span>
        <textarea
          className="input"
          rows={3}
          maxLength={300}
          value={thanks}
          onChange={(e) => setThanks(e.target.value)}
          placeholder="예: 함께해 주셔서 감사합니다. 보내 주신 마음 잊지 않겠습니다."
        />
      </label>
      {thanks !== savedThanks && (
        <button type="button" className="btn" onClick={saveThanks}>
          감사 인사 저장
        </button>
      )}
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
    </section>
  );
}
