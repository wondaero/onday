import { useState, type FormEvent } from 'react';
import {
  EVENT_TYPES,
  EVENT_TYPE_META,
  describeHistoryForOwner,
  formatWon,
  normalizePhone,
  parseAmount,
  type EventType,
  type LedgerDirection,
  type LedgerEntry,
} from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';

/** 장부: 확인된 신고는 자동 저장, 그 외는 수동 입력/수정 */
export function LedgerPage() {
  const { data: entries, reload } = useQuery(async () => {
    if (!supabase) return [] as LedgerEntry[];
    const { data, error } = await supabase.from('ledger_entries').select('*').order('event_date', { ascending: false, nullsFirst: false });
    if (error) throw error;
    return data as LedgerEntry[];
  }, []);
  const [editing, setEditing] = useState<LedgerEntry | 'new' | null>(null);
  const [q, setQ] = useState('');

  const list = (entries ?? []).filter((e) => !q || e.counterpart_name.includes(q) || e.group_label?.includes(q) || e.memo?.includes(q));
  const sum = (d: LedgerDirection) => list.filter((e) => e.direction === d).reduce((s, e) => s + (e.amount ?? 0), 0);

  async function remove(e: LedgerEntry) {
    if (!confirm(`${e.counterpart_name} 기록을 삭제할까요?`)) return;
    await requireSupabase().from('ledger_entries').delete().eq('id', e.id);
    void reload();
  }

  return (
    <main className="page">
      <h1>장부</h1>
      <div className="card">
        <p style={{ margin: 0 }}>
          준 금액 <b>{formatWon(sum('given'))}</b> · 받은 금액 <b>{formatWon(sum('received'))}</b>
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          금액란이 숫자인 기록만 합계에 들어갑니다.
        </p>
      </div>
      <input className="input" placeholder="이름·그룹·메모 검색" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 'var(--space-4)' }} />
      <button className="btn btn-primary btn-block" onClick={() => setEditing('new')}>
        직접 기록하기
      </button>
      {editing && (
        <EntryForm
          entry={editing === 'new' ? null : editing}
          onDone={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
      <ul className="list">
        {list.map((e) => (
          <li key={e.id}>
            <div style={{ flex: 1 }}>
              <b>{e.counterpart_name}</b> {e.group_label && <span className="badge">{e.group_label}</span>}
              <div className="small">{describeHistoryForOwner(e)}</div>
              {e.memo && <div className="small muted">{e.memo}</div>}
            </div>
            <button className="btn btn-ghost small" onClick={() => setEditing(e)}>
              수정
            </button>
            <button className="btn btn-ghost small" onClick={() => remove(e)}>
              삭제
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

function EntryForm({ entry, onDone }: { entry: LedgerEntry | null; onDone: () => void }) {
  const { session } = useAuth();
  const [direction, setDirection] = useState<LedgerDirection>(entry?.direction ?? 'given');
  const [name, setName] = useState(entry?.counterpart_name ?? '');
  const [phone, setPhone] = useState(entry?.counterpart_phone ?? '');
  const [amountText, setAmountText] = useState(entry?.amount?.toString() ?? '');
  const [gift, setGift] = useState(entry?.gift_note ?? '');
  const [eventType, setEventType] = useState<EventType | ''>(entry?.event_type ?? '');
  const [date, setDate] = useState(entry?.event_date ?? '');
  const [group, setGroup] = useState(entry?.group_label ?? '');
  const [memo, setMemo] = useState(entry?.memo ?? '');
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmount(amountText);
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (amount == null && !gift.trim()) return setError('금액이나 기타(선물 등) 중 하나는 입력해 주세요.');
    const row = {
      direction,
      counterpart_name: name.trim(),
      counterpart_phone: phone ? normalizePhone(phone) : null,
      amount,
      gift_note: gift.trim() || null,
      event_type: eventType || null,
      event_date: date || null,
      group_label: group.trim() || null,
      memo: memo.trim() || null,
    };
    const sb = requireSupabase();
    const { error } = entry
      ? await sb.from('ledger_entries').update(row).eq('id', entry.id)
      : await sb.from('ledger_entries').insert({ ...row, owner_id: session!.user.id });
    if (error) return setError('저장하지 못했습니다.');
    onDone();
  }

  return (
    <form className="card" onSubmit={save} style={{ marginTop: 'var(--space-4)' }}>
      <div className="chips field">
        <button type="button" className="chip" aria-pressed={direction === 'given'} onClick={() => setDirection('given')}>
          내가 줌
        </button>
        <button type="button" className="chip" aria-pressed={direction === 'received'} onClick={() => setDirection('received')}>
          내가 받음
        </button>
      </div>
      <label className="field">
        <span>이름</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>전화번호 (선택)</span>
        <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="field">
        <span>금액 (숫자)</span>
        <input className="input" inputMode="numeric" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
      </label>
      <label className="field">
        <span>기타 (현금이 아닌 것)</span>
        <input className="input" value={gift} onChange={(e) => setGift(e.target.value)} placeholder="예: 선물 — 약 5만 원 상당" />
      </label>
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          <span>행사</span>
          <select className="input" value={eventType} onChange={(e) => setEventType(e.target.value as EventType | '')}>
            <option value="">선택 안 함</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>날짜</span>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>그룹(관계)</span>
        <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="예: 회사, 대학 동기, 친척" />
      </label>
      <label className="field">
        <span>메모</span>
        <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="row">
        <button className="btn btn-primary" style={{ flex: 1 }}>
          저장
        </button>
        <button type="button" className="btn" onClick={onDone}>
          닫기
        </button>
      </div>
    </form>
  );
}
