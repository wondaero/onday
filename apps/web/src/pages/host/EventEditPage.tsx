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
import { DEMO_EVENTS } from '../../lib/demo';

/**
 * 이미 등록된 행사 수정 /host/events/:id/edit
 *  - 수정은 모두 같이: 최초 등록자와 초대받은 공동 관리자 모두 행사 정보·모든 계좌를 고칠 수 있다.
 *  - 돈 데이터는 계좌 관리자만: 각 계좌로 들어온 내역·장부는 그 계좌 관리자만 본다.
 *  - 계좌 삭제와 "관리자 넘기기"는 그 계좌의 관리자만 (신랑이 혼자 등록한 신부 계좌를 신부에게 넘길 때).
 * 권한은 DB(RLS + 트리거)가 강제한다.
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
  /** 불러올 때의 관리자 (넘기기 판단용) */
  orig_owner?: string | null;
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
    orig_owner: s.owner_profile_id ?? null,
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
  const [members, setMembers] = useState<Array<{ profile_id: string; name: string | null; is_owner: boolean }>>([]);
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
      setMembers([
        { profile_id: DEMO_UID.owner, name: '김민수', is_owner: true },
        { profile_id: DEMO_UID.co_host, name: '이지은', is_owner: false },
      ]);
      // 신랑이 혼자 신랑·신부 계좌를 다 등록해 둔 상태
      setSides([toDraft({ ...d.sides[0]!, owner_profile_id: DEMO_UID.owner }), toDraft({ ...d.sides[1]!, owner_profile_id: DEMO_UID.owner })]);
      return;
    }
    (async () => {
      const sb = requireSupabase();
      const { data: e } = await sb.from('events').select('*').eq('id', id).maybeSingle();
      if (!e) return setError('행사를 찾을 수 없거나 권한이 없습니다.');
      const [{ data: s }, { data: m }] = await Promise.all([
        sb.from('event_sides').select('*').eq('event_id', id).order('sort_order'),
        sb.rpc('get_event_members', { p_event_id: id }),
      ]);
      setEv(e as OndayEvent);
      setMembers((m ?? []) as typeof members);
      setSides(((s ?? []) as EventSide[]).map(toDraft));
    })();
  }, [id, demo]);

  if (error && !ev) return <p className="page">{error}</p>;
  if (!ev) return <p className="page muted">불러오는 중…</p>;

  const isOwner = ev.owner_id === uid;
  const isMine = (s: SideDraft) => !s.id || s.owner_profile_id === uid;
  const nameOf = (pid: string | null) => members.find((m) => m.profile_id === pid)?.name ?? '구성원';

  function update(i: number, patch: Partial<SideDraft>) {
    setSides((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
    setSaved(null);
  }
  function addSide() {
    const used = new Set(sides.filter((s) => !s.removed).map((s) => s.label.trim()));
    const next = EVENT_TYPE_META[ev!.type].defaultSides.find((l) => !used.has(l)) ?? '';
    // 새로 추가한 계좌의 관리자는 나 (그 계좌로 들어온 기록은 내 장부로)
    setSides((p) => [...p, toDraft({ label: next, owner_profile_id: uid })]);
  }

  async function save() {
    setError(null);
    for (const s of sides.filter((x) => !x.removed)) {
      if (!s.label.trim()) return setError('계좌 이름(예: 신부)을 입력해 주세요.');
      if (s.toss_link && !sanitizeRemitLink(s.toss_link, 'toss')) return setError(`${s.label}: 토스 링크 형식을 확인해 주세요.`);
      if (s.kakaopay_link && !sanitizeRemitLink(s.kakaopay_link, 'kakaopay')) return setError(`${s.label}: 카카오페이 링크 형식을 확인해 주세요.`);
    }
    if (demo) return setSaved('미리보기라 저장되지 않습니다. 실제로는 이 계좌가 행사에 추가되고, 이 계좌용 QR이 만들어집니다.');

    setBusy(true);
    const sb = requireSupabase();
    try {
      {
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
        const row: Record<string, unknown> = {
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
          // 관리자 넘기기는 바뀐 경우에만 보낸다 (현재 관리자만 가능, DB가 검사)
          if (s.owner_profile_id !== s.orig_owner) row.owner_profile_id = s.owner_profile_id;
          const { error } = await sb.from('event_sides').update(row).eq('id', s.id);
          if (error) throw error;
        } else if (!s.removed) {
          const { error } = await sb.from('event_sides').insert({ ...row, event_id: ev!.id });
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
        {isOwner ? '최초 등록자' : '공동 관리자'}입니다. 행사 정보와 모든 계좌를 함께 고칠 수 있어요. 받은 내역과 장부는 각 계좌의 관리자만 볼 수 있어요.
      </p>
      {demo && (
        <div className="row small" style={{ marginBottom: 'var(--space-4)' }}>
          <span className="muted">미리보기 보기 전환:</span>
          <Link to={`/host/events/demo/edit`}>신랑(최초 등록자)</Link>
          <Link to={`/host/events/demo/edit?as=cohost`}>신부(초대받은 공동 관리자)</Link>
        </div>
      )}

      <h2>행사 정보</h2>
      {(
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
      )}

      <h2>받는 곳 (계좌)</h2>
      {visible.map(({ s, i }) => (
          <section className="card" key={i}>
            <div className="row small" style={{ justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
              {!s.id ? <span className="badge">새 계좌</span> : <span />}
              <span className="muted">
                관리: <b>{s.owner_profile_id === uid ? '나' : nameOf(s.owner_profile_id)}</b>
              </span>
            </div>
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
            {s.id && s.orig_owner === uid && members.length > 1 && (
              <label className="field">
                <span>이 계좌 관리자 (받은 내역·장부를 볼 사람)</span>
                <select className="input" value={s.owner_profile_id ?? ''} onChange={(e) => update(i, { owner_profile_id: e.target.value })}>
                  {members.map((m) => (
                    <option key={m.profile_id} value={m.profile_id}>
                      {m.profile_id === uid ? `나 (${m.name ?? ''})` : m.name ?? '구성원'}
                    </option>
                  ))}
                </select>
                {s.owner_profile_id !== uid && (
                  <small style={{ color: 'var(--status-warn)' }}>저장하면 이 계좌의 받은 내역은 {nameOf(s.owner_profile_id)}님만 볼 수 있고, 나는 볼 수 없어요.</small>
                )}
              </label>
            )}
            {visible.length > 1 && isMine(s) && (
              <button type="button" className="btn btn-ghost" onClick={() => (s.id ? update(i, { removed: true }) : setSides((p) => p.filter((_, idx) => idx !== i)))}>
                이 계좌 삭제
              </button>
            )}
          </section>
      ))}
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
