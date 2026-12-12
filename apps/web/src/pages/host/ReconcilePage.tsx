import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { formatWon, parseAmount, type Contribution, type EventSide, type OndayEvent } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useAuth } from '../../lib/auth';
import { useEventMode } from '../../lib/theme';
import { demoReconcile } from '../../lib/demo';
import { AmountInput } from '../../components/AmountInput';

/**
 * 받은 기록 확인 (온데이는 계좌와 연결돼 있지 않다 → 통장 입금 내역과 눈으로 맞춰 본다)
 *  - 확인 전(reported): 하객이 "보냈어요"라고만 남긴 기록. 통장과 맞춰 보고 '입금 확인'
 *  - 확인함(confirmed) / 직접 추가(unmatched): 장부에 반영됨
 *  - 지우기: 두 번 등록·안 들어옴·잘못 적음. 실제 삭제가 아니라 표시만 하고 되돌릴 수 있다
 *  - 메모: 이 측 관리자만 읽는다 (하객은 못 봄, contribution_reviews)
 */
export type RemoveReason = 'duplicate' | 'not_received' | 'mistake';
export interface Review {
  note: string | null;
  removed_reason: RemoveReason | null;
}
export interface ReconcileData {
  event: OndayEvent;
  sides: EventSide[];
  list: Contribution[];
  reviews: Record<string, Review>;
  /** 직접 추가할 수 있는 (내가 관리하는) 측 */
  mySides: EventSide[];
}

const REASONS: Array<[RemoveReason, string]> = [
  ['duplicate', '두 번 등록됨'],
  ['not_received', '안 들어옴'],
  ['mistake', '잘못 적음'],
];
const reasonLabel = (r: RemoveReason) => REASONS.find(([k]) => k === r)?.[1] ?? '';

type Filter = 'all' | 'todo' | 'done' | 'dup' | 'removed';

/** 같은 측에 같은 이름(띄어쓰기 무시)·같은 금액이 2건 이상이면 중복 의심 */
function duplicateIds(list: Contribution[], reviews: Record<string, Review>): Set<string> {
  const groups = new Map<string, string[]>();
  for (const c of list) {
    if (reviews[c.id]?.removed_reason) continue;
    const key = `${c.side_id ?? ''}|${c.guest_name.replace(/\s+/g, '')}|${c.amount}`;
    groups.set(key, [...(groups.get(key) ?? []), c.id]);
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat());
}

export function ReconcilePage() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { data, reload, setData } = useQuery(async (): Promise<ReconcileData | null> => {
    if (!supabase) return demoReconcile(id);
    const [ev, sides, list] = await Promise.all([
      supabase.from('events').select('*').eq('id', id).single(),
      supabase.from('event_sides').select('*').eq('event_id', id).order('sort_order'),
      supabase
        .from('contributions')
        .select('*, contribution_reviews(note, removed_reason)')
        .eq('event_id', id)
        .order('created_at', { ascending: false }),
    ]);
    const reviews: Record<string, Review> = {};
    const rows = (list.data ?? []) as Array<Contribution & { contribution_reviews: Review | Review[] | null }>;
    for (const r of rows) {
      const rv = Array.isArray(r.contribution_reviews) ? r.contribution_reviews[0] : r.contribution_reviews;
      if (rv) reviews[r.id] = rv;
    }
    const allSides = (sides.data ?? []) as EventSide[];
    return {
      event: ev.data as OndayEvent,
      sides: allSides,
      list: rows.map(({ contribution_reviews: _, ...c }) => c as Contribution),
      reviews,
      mySides: allSides.filter((s) => s.owner_profile_id === uid),
    };
  }, [id, uid]);
  const terms = useEventMode(data?.event.mode);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<{ id: string; panel: 'note' | 'remove' } | null>(null);

  if (!data) return <p className="page muted">불러오는 중…</p>;
  if (!data.event) return <p className="page muted">행사를 찾지 못했어요.</p>;

  const { list, reviews } = data;
  const removed = (c: Contribution) => !!reviews[c.id]?.removed_reason;
  const live = list.filter((c) => !removed(c));
  const dups = duplicateIds(list, reviews);
  const todo = live.filter((c) => c.status === 'reported');
  const done = live.filter((c) => c.status !== 'reported');
  const total = done.reduce((sum, c) => sum + c.amount, 0);
  const counts: Record<Filter, number> = {
    all: live.length,
    todo: todo.length,
    done: done.length,
    dup: dups.size,
    removed: list.length - live.length,
  };
  const shown =
    filter === 'all' ? live : filter === 'todo' ? todo : filter === 'done' ? done : filter === 'dup' ? live.filter((c) => dups.has(c.id)) : list.filter(removed);
  const sideLabel = (sid: string | null) => data.sides.find((s) => s.id === sid)?.label ?? '';

  /** 데모는 화면 안에서만 바꾸고, 실제는 DB 함수 호출 후 다시 불러온다 */
  async function act(rpc: string, args: Record<string, unknown>, local: (d: ReconcileData) => ReconcileData) {
    if (!supabase) {
      setData((d) => (d ? local(d) : d));
      return true;
    }
    const { error } = await requireSupabase().rpc(rpc, args);
    if (error) {
      alert(error.message.includes('removed') ? '지운 기록이에요. 먼저 되돌려 주세요.' : '바꾸지 못했어요. 잠시 뒤 다시 해 주세요.');
      return false;
    }
    await reload();
    return true;
  }
  const withReview = (d: ReconcileData, cid: string, patch: Partial<Review>): ReconcileData => ({
    ...d,
    reviews: { ...d.reviews, [cid]: { note: null, removed_reason: null, ...d.reviews[cid], ...patch } },
  });

  const setStatus = (c: Contribution, status: Contribution['status']) =>
    act('set_contribution_status', { p_id: c.id, p_status: status }, (d) => ({
      ...d,
      list: d.list.map((x) => (x.id === c.id ? { ...x, status } : x)),
    }));
  const saveNote = (c: Contribution, note: string) =>
    act('set_contribution_note', { p_id: c.id, p_note: note }, (d) => withReview(d, c.id, { note: note.trim() || null }));
  const remove = (c: Contribution, reason: RemoveReason) =>
    act('remove_contribution', { p_id: c.id, p_reason: reason }, (d) => withReview(d, c.id, { removed_reason: reason }));
  const restore = (c: Contribution) =>
    act('restore_contribution', { p_id: c.id }, (d) => withReview(d, c.id, { removed_reason: null }));

  return (
    <main className="page">
      <h1>받은 {terms.money} 확인</h1>
      <p className="muted">
        온데이는 통장과 연결돼 있지 않아요. 하객이 남긴 기록을 <b>통장 입금 내역과 하나씩 맞춰 보고</b> 확인해 주세요. 확인한 기록만 장부에 들어가요.
      </p>

      <div className="card stat-pair">
        <div>
          <span className="small muted">확인된 합계</span>
          <strong>{formatWon(total)}</strong>
        </div>
        <div>
          <span className="small muted">확인 전</span>
          <strong>{todo.length}건</strong>
        </div>
        <p className="small muted">내가 관리하는 계좌로 들어온 기록만 보여요.</p>
      </div>

      <div className="chips filter-chips" role="group" aria-label="기록 거르기">
        {(
          [
            ['all', '전체'],
            ['todo', '확인 전'],
            ['done', '확인함'],
            ['dup', '중복 의심'],
            ['removed', '지운 기록'],
          ] as Array<[Filter, string]>
        )
          .filter(([f]) => f === 'all' || f === 'todo' || counts[f] > 0 || filter === f)
          .map(([f, label]) => (
            <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label}
              <span className="chip-count">{counts[f]}</span>
            </button>
          ))}
      </div>
      {filter === 'dup' && <p className="small muted">같은 이름·같은 금액이 두 번 있어요. 통장에 한 번만 들어왔으면 하나를 지워 주세요.</p>}
      {filter === 'removed' && <p className="small muted">지운 기록은 합계와 장부에서 빠져요. 하객 쪽 기록은 그대로예요.</p>}

      {shown.length === 0 && <p className="muted">해당하는 기록이 없어요.</p>}
      <ul className="list review-list">
        {shown.map((c) => {
          const rv = reviews[c.id];
          const isRemoved = removed(c);
          const panel = open?.id === c.id ? open.panel : null;
          return (
            <li key={c.id} className={isRemoved ? 'review-row is-removed' : 'review-row'}>
              <div className="review-head">
                <div className="row-title">
                  <b>{c.guest_name}</b>
                  {sideLabel(c.side_id) && <span className="small muted">{sideLabel(c.side_id)}</span>}
                </div>
                <strong>{formatWon(c.amount)}</strong>
              </div>
              <div className="row-title">
                {isRemoved ? (
                  <span className="badge">지움 · {reasonLabel(rv!.removed_reason!)}</span>
                ) : c.status === 'reported' ? (
                  <span className="badge badge-warn">확인 전</span>
                ) : (
                  <span className="badge status-ok">{c.status === 'unmatched' ? '직접 추가' : '확인함'}</span>
                )}
                {c.method === 'in_person' && <span className="badge">봉투</span>}
                {!isRemoved && dups.has(c.id) && <span className="badge badge-warn">중복 의심</span>}
                <span className="small muted">{new Date(c.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              {c.memo && <div className="small muted">하객 메모: {c.memo}</div>}
              {c.message && <div className="small">“{c.message}”</div>}
              {rv?.note && panel !== 'note' && <p className="host-note">내 메모: {rv.note}</p>}

              {panel === 'note' && (
                <NoteEditor
                  initial={rv?.note ?? ''}
                  onCancel={() => setOpen(null)}
                  onSave={async (v) => {
                    if (await saveNote(c, v)) setOpen(null);
                  }}
                />
              )}
              {panel === 'remove' && (
                <RemovePanel
                  onCancel={() => setOpen(null)}
                  onRemove={async (r) => {
                    if (await remove(c, r)) setOpen(null);
                  }}
                />
              )}

              {!panel && (
                <div className="review-actions">
                  {isRemoved ? (
                    <button type="button" className="btn" onClick={() => void restore(c)}>
                      되돌리기
                    </button>
                  ) : c.status === 'reported' ? (
                    <button type="button" className="btn btn-primary" onClick={() => void setStatus(c, 'confirmed')}>
                      {c.method === 'in_person' ? '받음 확인' : '입금 확인'}
                    </button>
                  ) : (
                    <button type="button" className="btn btn-ghost" onClick={() => void setStatus(c, 'reported')}>
                      확인 취소
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => setOpen({ id: c.id, panel: 'note' })}>
                    {rv?.note ? '메모 고치기' : '메모'}
                  </button>
                  {!isRemoved && (
                    <button type="button" className="btn btn-ghost btn-danger" onClick={() => setOpen({ id: c.id, panel: 'remove' })}>
                      지우기
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {data.mySides.length > 0 && (
        <ManualAdd
          sides={data.mySides}
          onAdd={async (row) => {
            if (!supabase) {
              const c: Contribution = {
                id: `local-${Date.now()}`,
                event_id: id,
                side_id: row.sideId,
                guest_name: row.name,
                guest_profile_id: null,
                amount: row.amount,
                memo: row.memo || null,
                message: null,
                status: 'unmatched',
                source: 'manual',
                method: 'transfer',
                created_at: new Date().toISOString(),
                confirmed_at: new Date().toISOString(),
              };
              setData((d) => (d ? { ...d, list: [c, ...d.list] } : d));
              return true;
            }
            const sb = requireSupabase();
            const { data: added, error } = await sb
              .from('contributions')
              .insert({ event_id: id, side_id: row.sideId, guest_name: row.name, amount: row.amount, memo: row.memo || null, source: 'manual', status: 'reported' })
              .select('id')
              .single();
            if (error || !added) {
              alert('추가하지 못했어요.');
              return false;
            }
            await sb.rpc('set_contribution_status', { p_id: added.id, p_status: 'unmatched' });
            await reload();
            return true;
          }}
        />
      )}
    </main>
  );
}

function NoteEditor({ initial, onSave, onCancel }: { initial: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <div className="review-panel">
      <label className="field">
        <span>내 메모 (하객은 못 봐요)</span>
        <textarea className="input" rows={2} maxLength={300} value={v} autoFocus placeholder="예: 12/3 통장 확인, 어머니 친구분" onChange={(e) => setV(e.target.value)} />
      </label>
      <div className="review-actions">
        <button type="button" className="btn btn-primary" onClick={() => onSave(v)}>
          저장
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  );
}

function RemovePanel({ onRemove, onCancel }: { onRemove: (r: RemoveReason) => void; onCancel: () => void }) {
  const [reason, setReason] = useState<RemoveReason | null>(null);
  return (
    <div className="review-panel">
      <p className="small" style={{ margin: '0 0 var(--space-2)' }}>
        <b>왜 지우나요?</b> 지워도 '지운 기록'에서 되돌릴 수 있어요.
      </p>
      <div className="chips" role="group" aria-label="지우는 이유">
        {REASONS.map(([k, label]) => (
          <button key={k} type="button" className="chip" aria-pressed={reason === k} onClick={() => setReason(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="review-actions">
        <button type="button" className="btn btn-primary" disabled={!reason} onClick={() => reason && onRemove(reason)}>
          지우기
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  );
}

interface ManualRow {
  name: string;
  amount: number;
  sideId: string | null;
  memo: string;
}

/** 하객 기록 없이 통장에 들어온 돈·봉투를 직접 추가 */
function ManualAdd({ sides, onAdd }: { sides: EventSide[]; onAdd: (row: ManualRow) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [sideId, setSideId] = useState<string>('');
  const chosen = sideId || sides[0]?.id || '';
  const [memo, setMemo] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmount(amountText);
    if (!name.trim() || !amount) return;
    if (await onAdd({ name: name.trim(), amount, sideId: chosen || null, memo })) {
      setName('');
      setAmountText('');
      setMemo('');
    }
  }

  return (
    <form className="card" onSubmit={add} style={{ marginTop: 'var(--space-5)' }}>
      <h2>기록 없이 들어온 돈 추가</h2>
      <p className="small muted">통장엔 들어왔는데 하객 기록이 없을 때, 입금자명으로 적어 두세요.</p>
      <label className="field">
        <span>입금자명</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>금액</span>
        <AmountInput value={amountText} onChange={setAmountText} />
      </label>
      {sides.length > 1 && (
        <label className="field">
          <span>계좌</span>
          <select className="input" value={chosen} onChange={(e) => setSideId(e.target.value)}>
            {sides.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>메모</span>
        <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>
      <button className="btn btn-primary btn-block">추가</button>
    </form>
  );
}
