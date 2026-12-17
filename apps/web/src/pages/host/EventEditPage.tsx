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
import { Sheet } from '../../components/Sheet';
import { PHOTO_BUCKET } from '../../lib/photo';

/**
 * 이미 등록된 행사 수정 /host/events/:id/edit
 *  - 공동 관리자는 초대 링크로 '참여 요청' → 최초 등록자가 수락하면서 권한을 고른다.
 *    행사 정보 수정·알림 보내기·계좌 추가(기본 켜짐), 남의 계좌 정보 수정(기본 꺼짐). 자기 계좌는 늘 고칠 수 있다.
 *  - 계좌 정보가 바뀌면 누가 언제 바꿨는지 남고 구성원 모두 본다.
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

export interface Member {
  profile_id: string;
  name: string | null;
  is_owner: boolean;
  status: 'pending' | 'active';
  can_edit_info: boolean;
  can_notify: boolean;
  can_add_side: boolean;
  can_edit_accounts: boolean;
  requested_at?: string;
}
interface SideChange {
  id: string;
  side_label: string;
  changed_by: string | null;
  changed_at: string;
}
type Perms = Pick<Member, 'can_edit_info' | 'can_notify' | 'can_add_side' | 'can_edit_accounts'>;
const PERM_ITEMS: Array<[keyof Perms, string, string]> = [
  ['can_edit_info', '행사 정보 수정', '날짜·장소·사진·안내 문구'],
  ['can_notify', '알림 보내기', '내 지인에게 이 행사 알림'],
  ['can_add_side', '계좌 추가', '새 계좌 등록 (등록한 사람이 그 계좌 관리자)'],
  ['can_edit_accounts', '계좌 정보 수정', '다른 사람 계좌의 은행·번호·예금주까지 고치기. 돈이 걸린 권한이라 꼭 필요할 때만'],
];
const DEFAULT_PERMS: Perms = { can_edit_info: true, can_notify: true, can_add_side: true, can_edit_accounts: false };
const ALL_PERMS: Perms = { can_edit_info: true, can_notify: true, can_add_side: true, can_edit_accounts: true };
const member = (profile_id: string, name: string, is_owner: boolean, status: Member['status'] = 'active', perms: Perms = is_owner ? ALL_PERMS : DEFAULT_PERMS): Member => ({
  profile_id, name, is_owner, status, ...perms,
});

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
  const [members, setMembers] = useState<Member[]>([]);
  const [changes, setChanges] = useState<SideChange[]>([]);
  const [reload, setReload] = useState(0);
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
        member(DEMO_UID.owner, '김민수', true),
        member(DEMO_UID.co_host, '이지은', false),
        member('demo-mom', '박영숙', false, 'pending'),
      ]);
      setChanges([{ id: 'c1', side_label: '신부', changed_by: DEMO_UID.co_host, changed_at: new Date(Date.now() - 3 * 3600e3).toISOString() }]);
      // 신랑이 혼자 신랑·신부 계좌를 다 등록해 둔 상태
      setSides([toDraft({ ...d.sides[0]!, owner_profile_id: DEMO_UID.owner }), toDraft({ ...d.sides[1]!, owner_profile_id: DEMO_UID.co_host })]);
      return;
    }
    (async () => {
      const sb = requireSupabase();
      const { data: e } = await sb.from('events').select('*').eq('id', id).maybeSingle();
      if (!e) return setError('행사를 찾을 수 없거나 권한이 없습니다.');
      const [{ data: s }, { data: m }, { data: c }] = await Promise.all([
        sb.from('event_sides').select('*').eq('event_id', id).order('sort_order'),
        sb.rpc('get_event_members', { p_event_id: id }),
        sb.from('event_side_changes').select('id, side_label, changed_by, changed_at').eq('event_id', id).order('changed_at', { ascending: false }).limit(10),
      ]);
      setEv(e as OndayEvent);
      setMembers((m ?? []) as Member[]);
      setChanges((c ?? []) as SideChange[]);
      setSides(((s ?? []) as EventSide[]).map(toDraft));
    })();
  }, [id, demo, reload]);

  if (error && !ev) return <p className="page">{error}</p>;
  if (!ev) return <p className="page muted">불러오는 중…</p>;

  const isOwner = ev.owner_id === uid;
  const isMine = (s: SideDraft) => !s.id || s.owner_profile_id === uid;
  const nameOf = (pid: string | null) => members.find((m) => m.profile_id === pid)?.name ?? '구성원';
  // 내 권한 (주인은 모두). DB가 다시 강제하고, 화면은 못 고치는 칸을 잠가 둔다
  const me = members.find((m) => m.profile_id === uid);
  const perms: Perms = isOwner ? ALL_PERMS : me ?? DEFAULT_PERMS;
  const canEditSide = (s: SideDraft) => isMine(s) || perms.can_edit_accounts;
  const active = members.filter((m) => m.status === 'active');
  const pending = members.filter((m) => m.status === 'pending');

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
      if (perms.can_edit_info) {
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
        } else if (!s.removed && s.id && canEditSide(s)) {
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
        {isOwner
          ? '최초 등록자입니다. 함께 관리할 사람의 참여 요청을 수락하고 권한을 정할 수 있어요.'
          : `공동 관리자입니다. ${PERM_ITEMS.filter(([k]) => perms[k]).map(([, l]) => l).join(' · ') || '보기만'} 할 수 있어요.`}{' '}
        받은 내역과 장부는 각 계좌의 관리자만 볼 수 있어요.
      </p>
      {demo && (
        <div className="row small" style={{ marginBottom: 'var(--space-4)' }}>
          <span className="muted">미리보기 보기 전환:</span>
          <Link to={`/host/events/demo/edit`}>신랑(최초 등록자)</Link>
          <Link to={`/host/events/demo/edit?as=cohost`}>신부(초대받은 공동 관리자)</Link>
        </div>
      )}

      {isOwner && <MembersSection eventId={ev.id} uid={uid} demo={demo} members={members} pending={pending} sides={sides} onChanged={() => setReload((n) => n + 1)} />}

      <h2>행사 정보</h2>
      {!perms.can_edit_info && <p className="small muted">행사 정보 수정 권한이 없어요. 필요하면 최초 등록자에게 요청해 주세요.</p>}
      {(
        <fieldset className="card" disabled={!perms.can_edit_info} style={{ border: 0, minWidth: 0 }}>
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
        </fieldset>
      )}

      <h2>받는 곳 (계좌)</h2>
      {changes.length > 0 && (
        <details className="card side-changes" open={Date.now() - Date.parse(changes[0]!.changed_at) < 3 * 86400e3}>
          <summary>계좌 변경 기록 {changes.length}건</summary>
          <ul className="small" style={{ margin: 'var(--space-2) 0 0', paddingLeft: '1.25rem' }}>
            {changes.map((c) => (
              <li key={c.id}>
                {new Date(c.changed_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · <b>{c.side_label}</b> 계좌를{' '}
                {c.changed_by === uid ? '내가' : `${nameOf(c.changed_by)}님이`} 바꿨어요
              </li>
            ))}
          </ul>
        </details>
      )}
      {visible.map(({ s, i }) => (
          <fieldset className="card" key={i} disabled={!canEditSide(s)} style={{ border: 0, minWidth: 0 }}>
            {!canEditSide(s) && <p className="small muted" style={{ marginTop: 0 }}>다른 분이 관리하는 계좌예요. 계좌 정보 수정 권한이 있어야 고칠 수 있어요.</p>}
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
            {s.id && s.orig_owner === uid && active.length > 1 && (
              <label className="field">
                <span>이 계좌 관리자 (받은 내역·장부를 볼 사람)</span>
                <select className="input" value={s.owner_profile_id ?? ''} onChange={(e) => update(i, { owner_profile_id: e.target.value })}>
                  {active.map((m) => (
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
          </fieldset>
      ))}
      {perms.can_add_side && (
        <button type="button" className="btn btn-block" onClick={addSide}>
          + 계좌 추가
        </button>
      )}

      {error && <p role="alert" style={{ color: 'var(--danger)', marginTop: 'var(--space-4)' }}>{error}</p>}
      {saved && <p className="notice" style={{ marginTop: 'var(--space-4)' }}>{saved}</p>}
      <button className="btn btn-primary btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={save} disabled={busy}>
        {busy ? '저장 중…' : '저장'}
      </button>
      {isOwner && <DeleteEventSection eventId={ev.id} title={ev.title} demo={demo} />}
    </main>
  );
}

/**
 * 행사 지우기 (최초 등록자만). 지우기 전에 무엇이 지워지는지 숫자로 보여 주고 한 번 더 묻는다.
 * 지워짐: 행사·계좌·QR·하객이 남긴 기록·공동 관리자 연결·장부의 받은 마음·대표 사진.
 * 하객 쪽 보낸 마음·일정·'나만 보는 메모'는 남고 '주최 측이 삭제한 행사'로 표시된다 (DB 트리거 on_event_delete).
 */
function DeleteEventSection({ eventId, title, demo }: { eventId: string; title: string; demo: boolean }) {
  const navigate = useNavigate();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<{ guests: number; received: number; members: number } | null>(null);
  const open = async () => {
    setAsk(true);
    if (demo || !supabase) return setCounts({ guests: 3, received: 2, members: 1 });
    const sb = requireSupabase();
    const head = { count: 'exact' as const, head: true };
    const [g, r, m] = await Promise.all([
      sb.from('contributions').select('id', head).eq('event_id', eventId),
      sb.from('ledger_entries').select('id', head).eq('event_id', eventId).eq('direction', 'received'),
      sb.from('event_members').select('profile_id', head).eq('event_id', eventId),
    ]);
    setCounts({ guests: g.count ?? 0, received: r.count ?? 0, members: m.count ?? 0 });
  };
  const remove = async () => {
    if (demo || !supabase) {
      alert('예시 화면이라 지워지지 않아요.');
      return setAsk(false);
    }
    setBusy(true);
    const sb = requireSupabase();
    // 대표 사진 파일은 DB와 따로 있어 먼저 지운다 (행사가 지워지면 폴더 권한을 확인할 수 없다)
    const files = await sb.storage.from(PHOTO_BUCKET).list(eventId);
    if (files.data?.length) await sb.storage.from(PHOTO_BUCKET).remove(files.data.map((f) => `${eventId}/${f.name}`));
    const { error } = await sb.from('events').delete().eq('id', eventId);
    setBusy(false);
    if (error) return alert('지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    navigate('/host/events', { replace: true });
  };
  return (
    <>
      <button type="button" className="btn btn-ghost btn-danger btn-block" style={{ marginTop: 'var(--space-6)' }} onClick={() => void open()}>
        이 행사 지우기
      </button>
      {ask && (
        <Sheet title="이 행사를 지울까요?" onClose={() => setAsk(false)}>
          <p style={{ marginTop: 0 }}>
            <b>{title}</b>을(를) 지우면 되돌릴 수 없어요.
          </p>
          {!counts ? (
            <p className="small muted">확인하는 중…</p>
          ) : (
            <ul className="small delete-list">
              <li>행사 정보·계좌·QR</li>
              <li>하객이 남긴 기록 {counts.guests}건</li>
              <li>장부의 받은 마음 {counts.received}건</li>
              {counts.members > 0 && <li>함께 관리하는 분 {counts.members}명의 연결</li>}
            </ul>
          )}
          <p className="small muted">하객이 자기 장부에 남긴 보낸 마음은 지워지지 않고, '주최 측이 삭제한 행사'로 표시돼요.</p>
          <div className="row btn-pair">
            <button type="button" className="btn" onClick={() => setAsk(false)}>
              취소
            </button>
            <button type="button" className="btn btn-danger" disabled={busy || !counts} onClick={() => void remove()}>
              {busy ? '지우는 중…' : '지우기'}
            </button>
          </div>
        </Sheet>
      )}
    </>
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

/** 함께 관리하는 사람 (최초 등록자만): 참여 요청 수락·거절, 권한 바꾸기, 내보내기 */
function MembersSection({ eventId, uid, demo, members, pending, sides, onChanged }: {
  eventId: string; uid: string; demo: boolean; members: Member[]; pending: Member[]; sides: SideDraft[]; onChanged: () => void;
}) {
  const [target, setTarget] = useState<Member | null>(null);
  const others = members.filter((m) => !m.is_owner && m.status === 'active');
  async function remove(m: Member, reject: boolean) {
    if (!confirm(reject ? `${m.name ?? '이 분'}님의 참여 요청을 거절할까요?` : `${m.name ?? '이 분'}님을 내보낼까요? 이 분이 관리하던 계좌는 그대로 남아요.`)) return;
    if (demo) return alert('미리보기라 저장되지 않아요.');
    const { error } = await requireSupabase().from('event_members').delete().eq('event_id', eventId).eq('profile_id', m.profile_id);
    if (error) return alert('처리하지 못했어요. 잠시 뒤 다시 해 주세요.');
    onChanged();
  }
  return (
    <>
      <h2>함께 관리하는 사람</h2>
      {pending.length > 0 && (
        <section className="card stack member-requests">
          <b>참여 요청 {pending.length}건</b>
          <p className="small muted" style={{ margin: 0 }}>아는 분이 맞는지 이름을 확인하고 수락해 주세요. 모르는 이름이면 거절하세요.</p>
          {pending.map((m) => (
            <div key={m.profile_id} className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
              <span style={{ flex: 1 }}><b>{m.name ?? '이름 없음'}</b>님</span>
              <button type="button" className="btn btn-primary" onClick={() => setTarget(m)}>수락</button>
              <button type="button" className="btn" onClick={() => void remove(m, true)}>거절</button>
            </div>
          ))}
        </section>
      )}
      <section className="card stack">
        {others.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>아직 함께 관리하는 사람이 없어요. 행사 화면의 '함께 관리할 사람 초대'로 링크를 보내 주세요.</p>
        ) : (
          others.map((m) => (
            <div key={m.profile_id}>
              <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
                <span style={{ flex: 1 }}><b>{m.name ?? '구성원'}</b></span>
                <button type="button" className="btn btn-ghost small" onClick={() => setTarget(m)}>권한 바꾸기</button>
                <button type="button" className="btn btn-ghost small" onClick={() => void remove(m, false)}>내보내기</button>
              </div>
              <p className="small muted" style={{ margin: 0 }}>{PERM_ITEMS.filter(([k]) => m[k]).map(([, l]) => l).join(' · ') || '보기만'}</p>
            </div>
          ))
        )}
      </section>
      {target && <PermSheet eventId={eventId} uid={uid} demo={demo} member={target} sides={sides} onClose={() => setTarget(null)} onDone={() => { setTarget(null); onChanged(); }} />}
    </>
  );
}

function PermSheet({ eventId, uid, demo, member: m, sides, onClose, onDone }: {
  eventId: string; uid: string; demo: boolean; member: Member; sides: SideDraft[]; onClose: () => void; onDone: () => void;
}) {
  const isNew = m.status === 'pending';
  const [p, setP] = useState<Perms>(isNew ? DEFAULT_PERMS : { can_edit_info: m.can_edit_info, can_notify: m.can_notify, can_add_side: m.can_add_side, can_edit_accounts: m.can_edit_accounts });
  const [side, setSide] = useState('');
  const [busy, setBusy] = useState(false);
  // 넘길 수 있는 계좌: 내가 관리하는 저장된 계좌만 (DB도 같은 규칙)
  const mine = sides.filter((s) => s.id && !s.removed && s.orig_owner === uid);
  async function save() {
    if (demo) {
      alert('미리보기라 저장되지 않아요.');
      return onDone();
    }
    setBusy(true);
    const { error } = await requireSupabase().rpc('approve_member', {
      p_event_id: eventId, p_profile: m.profile_id,
      p_info: p.can_edit_info, p_notify: p.can_notify, p_add_side: p.can_add_side, p_accounts: p.can_edit_accounts,
      p_side: side || null,
    });
    setBusy(false);
    if (error) return alert('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    onDone();
  }
  return (
    <Sheet title={isNew ? `${m.name ?? '이 분'}님 수락` : `${m.name ?? '이 분'}님 권한`} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>무엇을 함께 할지 골라 주세요. 나중에 바꿀 수 있어요. 받은 내역은 권한과 상관없이 각 계좌 관리자만 봐요.</p>
      {PERM_ITEMS.map(([k, label, desc]) => (
        <label key={k} className="check-row" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={p[k]} onChange={(e) => {
              const on = e.target.checked;
              // 돈이 걸린 권한: 켤 때만 한 번 더 묻는다
              if (k === 'can_edit_accounts' && on && !confirm(`${m.name ?? '이 분'}님이 다른 사람 계좌의 은행·계좌번호·예금주까지 바꿀 수 있게 돼요.\n바뀌면 기록이 남지만, 하객이 바뀐 계좌로 보낼 수 있어요. 켤까요?`)) return;
              setP((s) => ({ ...s, [k]: on }));
            }} />
          <span>
            <b>{label}</b>
            <br />
            <span className="small muted">{desc}</span>
          </span>
        </label>
      ))}
      {p.can_edit_accounts && <p className="small" style={{ color: 'var(--status-warn)', marginTop: 0 }}>이 분이 계좌를 바꾸면 '계좌 변경 기록'에 남고, 함께 관리하는 모두가 볼 수 있어요.</p>}
      {mine.length > 0 && (
        <label className="field">
          <span>계좌 맡기기 (선택)</span>
          <select className="input" value={side} onChange={(e) => setSide(e.target.value)}>
            <option value="">맡기지 않음</option>
            {mine.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} 계좌
              </option>
            ))}
          </select>
          <small className="muted">맡기면 그 계좌로 들어온 내역은 이 분만 보고 확인해요. 나는 볼 수 없어요.</small>
        </label>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void save()}>
        {busy ? '저장 중…' : isNew ? '수락하기' : '저장'}
      </button>
    </Sheet>
  );
}
