import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { formatWon, parseAmount, type Contribution, type ContributionStatus, type EventSide, type OndayEvent } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useAuth } from '../../lib/auth';
import { useEventMode } from '../../lib/theme';

/**
 * 주최자 대조 화면 (MVP: 수동 체크)
 *  ✅ confirmed  — 신고했고 입금 확인됨
 *  ⚠ reported   — 신고만 있고 입금 미확인 → 통장과 대조 후 체크
 *  ❓ unmatched  — 입금은 됐는데 신고가 없음 → 주최자가 입금자명으로 직접 추가
 * 확인(✅/❓) 시 DB 함수가 장부에 자동 반영한다.
 */
const STATUS_VIEW: Record<ContributionStatus, { icon: string; label: string; cls: string }> = {
  confirmed: { icon: '✅', label: '입금 확인', cls: 'status-ok' },
  reported: { icon: '⚠', label: '입금 미확인', cls: 'status-warn' },
  unmatched: { icon: '❓', label: '신고 없이 입금', cls: 'status-unknown' },
};
const CONDOLENCE_ICON: Record<ContributionStatus, string> = { confirmed: '확인', reported: '미확인', unmatched: '직접 추가' };

export function ReconcilePage() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { data, reload } = useQuery(async () => {
    if (!supabase) return null;
    const [ev, sides, list] = await Promise.all([
      supabase.from('events').select('*').eq('id', id).single(),
      supabase.from('event_sides').select('*').eq('event_id', id).order('sort_order'),
      supabase.from('contributions').select('*').eq('event_id', id).order('created_at', { ascending: false }),
    ]);
    return { event: ev.data as OndayEvent, sides: (sides.data ?? []) as EventSide[], list: (list.data ?? []) as Contribution[] };
  }, [id]);
  const terms = useEventMode(data?.event.mode);
  const condolence = data?.event.mode === 'condolence';
  const [filter, setFilter] = useState<ContributionStatus | 'all'>('all');

  if (!data) return <p className="page muted">{supabase ? '불러오는 중…' : 'Supabase 미연결'}</p>;

  const sideLabel = (sid: string | null) => data.sides.find((s) => s.id === sid)?.label ?? '';
  const shown = data.list.filter((c) => filter === 'all' || c.status === filter);
  const total = data.list.filter((c) => c.status !== 'reported').reduce((sum, c) => sum + c.amount, 0);
  const count = (s: ContributionStatus) => data.list.filter((c) => c.status === s).length;

  async function setStatus(c: Contribution, status: ContributionStatus) {
    const { error } = await requireSupabase().rpc('set_contribution_status', { p_id: c.id, p_status: status });
    if (error) alert('변경하지 못했습니다.');
    void reload();
  }

  return (
    <main className="page">
      <h1>받은 {terms.money} 확인</h1>
      <p className="small muted">내가 관리하는 계좌로 들어온 기록만 보여요. 다른 측 기록은 그 계좌 관리자만 볼 수 있어요.</p>
      <p className="muted">통장 입금 내역과 하나씩 맞춰 보고 체크해 주세요. 확인한 내역은 장부에 자동으로 저장됩니다.</p>
      <div className="card">
        <p style={{ margin: 0 }}>
          확인된 합계 <b>{formatWon(total)}</b>
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          {condolence ? '' : '✅ '}확인 {count('confirmed')} · {condolence ? '' : '⚠ '}미확인 {count('reported')} · {condolence ? '' : '❓ '}직접 추가 {count('unmatched')}
        </p>
      </div>

      <div className="chips" style={{ marginBottom: 'var(--space-4)' }}>
        {(['all', 'reported', 'confirmed', 'unmatched'] as const).map((f) => (
          <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'all' ? '전체' : STATUS_VIEW[f].label}
          </button>
        ))}
      </div>

      <ul className="list">
        {shown.map((c) => {
          const v = STATUS_VIEW[c.status];
          return (
            <li key={c.id}>
              <span className={v.cls} style={{ width: '3.5rem', fontWeight: 700 }} aria-label={v.label}>
                {condolence ? CONDOLENCE_ICON[c.status] : v.icon}
              </span>
              <div style={{ flex: 1 }}>
                <div>
                  <b>{c.guest_name}</b> <span className="small muted">{sideLabel(c.side_id)}</span>
                </div>
                <div>
                  {formatWon(c.amount)}{' '}
                  {c.method === 'in_person' && (
                    <span className="badge" title="계좌이체가 아니라 봉투로 직접 냈어요. 방명록과 맞춰 보세요.">
                      봉투
                    </span>
                  )}
                </div>
                {c.memo && <div className="small muted">{c.memo}</div>}
                {c.message && <div className="small">“{c.message}”</div>}
              </div>
              {c.status === 'reported' ? (
                <button className="btn btn-primary" onClick={() => setStatus(c, 'confirmed')}>
                  {c.method === 'in_person' ? '받음 확인' : '입금 확인'}
                </button>
              ) : (
                <button className="btn btn-ghost small" onClick={() => setStatus(c, 'reported')}>
                  취소
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {data.sides.some((s) => s.owner_profile_id === uid) && (
        <ManualAdd eventId={id} sides={data.sides.filter((s) => s.owner_profile_id === uid)} onAdded={reload} />
      )}
    </main>
  );
}

/** ❓ 신고 없이 들어온 입금을 입금자명으로 직접 추가 */
function ManualAdd({ eventId, sides, onAdded }: { eventId: string; sides: EventSide[]; onAdded: () => void }) {
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [sideId, setSideId] = useState<string>('');
  const chosen = sideId || sides[0]?.id || '';
  const [memo, setMemo] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmount(amountText);
    if (!name.trim() || !amount) return;
    const sb = requireSupabase();
    const { data, error } = await sb
      .from('contributions')
      .insert({ event_id: eventId, side_id: chosen || null, guest_name: name.trim(), amount, memo: memo || null, source: 'manual', status: 'reported' })
      .select('id')
      .single();
    if (error || !data) return alert('추가하지 못했습니다.');
    await sb.rpc('set_contribution_status', { p_id: data.id, p_status: 'unmatched' });
    setName('');
    setAmountText('');
    setMemo('');
    onAdded();
  }

  return (
    <form className="card" onSubmit={add} style={{ marginTop: 'var(--space-5)' }}>
      <h2>신고 없이 들어온 입금 추가</h2>
      <label className="field">
        <span>입금자명</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>금액</span>
        <input className="input" inputMode="numeric" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
      </label>
      {sides.length > 1 && (
        <label className="field">
          <span>측</span>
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
