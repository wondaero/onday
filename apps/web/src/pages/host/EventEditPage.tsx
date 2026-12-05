import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  EVENT_TYPE_META,
  detailLinkFieldLabel,
  eventTypeLabel,
  sanitizeRemitLink,
  type EventSide,
  type OndayEvent,
} from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useEventMode } from '../../lib/theme';
import { formatEventDate } from '../../components/EventInfo';
import { DEMO_EVENTS } from '../../lib/demo';

/**
 * 이미 등록된 행사 수정 /host/events/:id/edit
 *  - 최초 등록자(owner): 행사 정보와 모든 계좌 수정
 *  - 공동 관리자(초대 링크로 참여): 행사 정보는 보기만, 계좌 추가 + 내가 추가한 계좌만 수정·삭제
 *    (내 계좌로 들어온 기록은 내 장부에 쌓인다)
 * 권한은 DB(RLS)가 강제하고, 화면은 그에 맞춰 입력칸을 열고 닫는다.
 */
interface SideDraft {
  id?: string; // 없으면 새 계좌
  label: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  toss_link: string;
  kakaopay_link: string;
  owner_profile_id: string | null;
  removed?: boolean;
}

const DEMO_UID = { owner: 'demo-owner', co_host: 'demo-bride' } as const;

function toDraft(s: Partial<EventSide> & { label: string }): SideDraft {
  return {
    id: s.id,
    label: s.label,
    bank_name: s.bank_name ?? '',
    account_number: s.account_number ?? '',
    account_holder: s.account_holder ?? '',
    toss_link: s.toss_link ?? '',
    kakaopay_link: s.kakaopay_link ?? '',
    owner_profile_id: s.owner_profile_id ?? null,
  };
}

export function EventEditPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  const demo = !supabase;
  const uid = demo ? (params.get('as') === 'cohost' ? DEMO_UID.co_host : DEMO_UID.owner) : (session?.user.id ?? '');

  const [ev, setEv] = useState<OndayEvent | null>(null);
  const [ownerName, setOwnerName] = useState<string | null>(null);
  const [sides, setSides] = useState<SideDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEventMode(ev?.mode);

  useEffect(() => {
    if (demo) {
      // 미리보기: 신랑이 등록한 결혼식에 계좌 1개(신랑)만 있는 상태
      const d = DEMO_EVENTS.demo!;
      setEv({ ...d, id: 'demo', owner_id: DEMO_UID.owner, public_slug: d.slug, join_token: 'demo', created_at: '' } as OndayEvent);
      setOwnerName('김민수');
      setSides([toDraft({ ...d.sides[0]!, owner_profile_id: null })]);
      return;
    }
    (async () => {
      const sb = requireSupabase();
      const { data: e } = await sb.from('events').select('*').eq('id', id).maybeSingle();
      if (!e) return setError('행사를 찾을 수 없거나 권한이 없습니다.');
      const [{ data: s }, { data: p }] = await Promise.all([
        sb.from('event_sides').select('*').eq('event_id', id).order('sort_order'),
        sb.from('profiles').select('name').eq('id', e.owner_id).maybeSingle(),
      ]);
      setEv(e as OndayEvent);
      setOwnerName((p?.name as string | undefined) ?? null);
      setSides(((s ?? []) as EventSide[]).map(toDraft));
    })();
  }, [id, demo]);

  if (error && !ev) return <p className="page">{error}</p>;
  if (!ev) return <p className="page muted">불러오는 중…</p>;

  const isOwner = ev.owner_id === uid;
  const canEditSide = (s: SideDraft) => isOwner || !s.id || s.owner_profile_id === uid;

  function update(i: number, patch: Partial<SideDraft>) {
    setSides((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
    setSaved(null);
  }
  function addSide() {
    const used = new Set(sides.filter((s) => !s.removed).map((s) => s.label.trim()));
    const next = EVENT_TYPE_META[ev!.type].defaultSides.find((l) => !used.has(l)) ?? '';
    // 공동 관리자가 추가한 계좌는 그 사람 장부로 (owner_profile_id = 나)
    setSides((p) => [...p, toDraft({ label: next, owner_profile_id: isOwner ? null : uid })]);
  }

  async function save() {
    setError(null);
    for (const s of sides.filter((x) => !x.removed && canEditSide(x))) {
      if (!s.label.trim()) return setError('계좌 이름(예: 신부)을 입력해 주세요.');
      if (s.toss_link && !sanitizeRemitLink(s.toss_link, 'toss')) return setError(`${s.label}: 토스 링크 형식을 확인해 주세요.`);
      if (s.kakaopay_link && !sanitizeRemitLink(s.kakaopay_link, 'kakaopay')) return setError(`${s.label}: 카카오페이 링크 형식을 확인해 주세요.`);
    }
    if (demo) return setSaved('미리보기라 저장되지 않습니다. 실제로는 이 계좌가 행사에 추가되고, 이 계좌용 QR이 만들어집니다.');

    setBusy(true);
    const sb = requireSupabase();
    try {
      if (isOwner) {
        const { error } = await sb
          .from('events')
          .update({
            title: ev!.title,
            starts_at: ev!.starts_at,
            venue_name: ev!.venue_name || null,
            venue_address: ev!.venue_address || null,
            map_url: ev!.map_url || null,
            detail_url: ev!.detail_url || null,
          })
          .eq('id', ev!.id);
        if (error) throw error;
      }
      for (const [i, s] of sides.entries()) {
        if (!canEditSide(s)) continue;
        const row = {
          label: s.label.trim(),
          sort_order: i,
          bank_name: s.bank_name || null,
          account_number: s.account_number || null,
          account_holder: s.account_holder || null,
          toss_link: sanitizeRemitLink(s.toss_link, 'toss'),
          kakaopay_link: sanitizeRemitLink(s.kakaopay_link, 'kakaopay'),
        };
        if (s.removed && s.id) {
          const { error } = await sb.from('event_sides').delete().eq('id', s.id);
          if (error) throw error;
        } else if (!s.removed && s.id) {
          const { error } = await sb.from('event_sides').update(row).eq('id', s.id);
          if (error) throw error;
        } else if (!s.removed) {
          const { error } = await sb.from('event_sides').insert({ ...row, event_id: ev!.id, owner_profile_id: s.owner_profile_id });
          if (error) throw error;
        }
      }
      navigate(`/host/events/${ev!.id}`);
    } catch {
      setError('저장하지 못했습니다. 권한이나 입력값을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const visible = sides.map((s, i) => ({ s, i })).filter(({ s }) => !s.removed);

  return (
    <main className="page">
      <h1>행사 수정</h1>
      <p className="notice small">
        {isOwner
          ? '최초 등록자입니다. 행사 정보와 모든 계좌를 고칠 수 있어요.'
          : `공동 관리자입니다. 행사 정보는 최초 등록자(${ownerName ?? '등록자'})만 고칠 수 있고, 내 계좌를 추가·수정할 수 있어요. 내 계좌로 들어온 기록은 내 장부에 쌓입니다.`}
      </p>
      {demo && (
        <div className="row small" style={{ marginBottom: 'var(--space-4)' }}>
          <span className="muted">미리보기 보기 전환:</span>
          <Link to={`/host/events/demo/edit`}>신랑(최초 등록자)</Link>
          <Link to={`/host/events/demo/edit?as=cohost`}>신부(초대받은 공동 관리자)</Link>
        </div>
      )}

      <h2>행사 정보</h2>
      {isOwner ? (
        <section className="card">
          <p className="small muted">종류: {eventTypeLabel(ev.type, ev.custom_type)} (종류는 바꿀 수 없어요)</p>
          <Field label="행사 이름" value={ev.title} onChange={(v) => setEv({ ...ev, title: v })} />
          <label className="field">
            <span>일시</span>
            <input
              className="input"
              type="datetime-local"
              value={toLocalInput(ev.starts_at)}
              onChange={(e) => e.target.value && setEv({ ...ev, starts_at: new Date(`${e.target.value}:00+09:00`).toISOString() })}
            />
          </label>
          <Field label="장소 이름" value={ev.venue_name ?? ''} onChange={(v) => setEv({ ...ev, venue_name: v })} />
          <Field label="주소" value={ev.venue_address ?? ''} onChange={(v) => setEv({ ...ev, venue_address: v })} />
          <Field label="지도 링크 (선택)" value={ev.map_url ?? ''} onChange={(v) => setEv({ ...ev, map_url: v })} placeholder="https://" />
          <Field label={`${detailLinkFieldLabel(ev.type)} (선택)`} value={ev.detail_url ?? ''} onChange={(v) => setEv({ ...ev, detail_url: v })} placeholder="https://" />
        </section>
      ) : (
        <section className="card">
          <p className="small muted" style={{ marginBottom: 'var(--space-1)' }}>{eventTypeLabel(ev.type, ev.custom_type)}</p>
          <p style={{ fontWeight: 700, margin: 0 }}>{ev.title}</p>
          <p className="small" style={{ margin: 0 }}>{formatEventDate(ev.starts_at)}</p>
          <p className="small muted" style={{ margin: 0 }}>{[ev.venue_name, ev.venue_address].filter(Boolean).join(' · ')}</p>
        </section>
      )}

      <h2>받는 곳 (계좌)</h2>
      {visible.map(({ s, i }) =>
        canEditSide(s) ? (
          <section className="card" key={i}>
            {!s.id && <span className="badge" style={{ marginBottom: 'var(--space-2)' }}>새 계좌</span>}
            <Field label="이름" value={s.label} onChange={(v) => update(i, { label: v })} placeholder="예: 신부" />
            <div className="row">
              <div style={{ flex: 1 }}>
                <Field label="은행" value={s.bank_name} onChange={(v) => update(i, { bank_name: v })} />
              </div>
              <div style={{ flex: 1 }}>
                <Field label="예금주" value={s.account_holder} onChange={(v) => update(i, { account_holder: v })} />
              </div>
            </div>
            <Field label="계좌번호" value={s.account_number} onChange={(v) => update(i, { account_number: v })} inputMode="numeric" />
            <Field label="토스 송금 링크 (선택)" value={s.toss_link} onChange={(v) => update(i, { toss_link: v })} placeholder="https://" />
            <Field label="카카오페이 송금 링크 (선택)" value={s.kakaopay_link} onChange={(v) => update(i, { kakaopay_link: v })} placeholder="https://qr.kakaopay.com/…" />
            {visible.length > 1 && (
              <button type="button" className="btn btn-ghost" onClick={() => (s.id ? update(i, { removed: true }) : setSides((p) => p.filter((_, idx) => idx !== i)))}>
                이 계좌 삭제
              </button>
            )}
          </section>
        ) : (
          <section className="card" key={i} style={{ background: 'var(--color-surface-muted)' }}>
            <b>{s.label}</b>
            <div className="small muted">
              {[s.bank_name, s.account_number, s.account_holder].filter(Boolean).join(' · ') || '계좌 미등록'}
            </div>
            <div className="small muted">다른 관리자의 계좌라 고칠 수 없어요.</div>
          </section>
        ),
      )}
      <button type="button" className="btn btn-block" onClick={addSide}>
        + 계좌 추가
      </button>

      {error && <p role="alert" style={{ color: 'var(--danger)', marginTop: 'var(--space-4)' }}>{error}</p>}
      {saved && <p className="notice" style={{ marginTop: 'var(--space-4)' }}>{saved}</p>}
      <button className="btn btn-primary btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={save} disabled={busy}>
        {busy ? '저장 중…' : '저장'}
      </button>
    </main>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; inputMode?: 'numeric' }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input className="input" value={props.value} onChange={(e) => props.onChange(e.target.value)} placeholder={props.placeholder} inputMode={props.inputMode} />
    </label>
  );
}

/** ISO → datetime-local 값 (한국 시간) */
function toLocalInput(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}
