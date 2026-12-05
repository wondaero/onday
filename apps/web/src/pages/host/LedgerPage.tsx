import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  EVENT_TYPES,
  EVENT_TYPE_META,
  describeHistoryForOwner,
  formatWon,
  kstDateKey,
  normalizePhone,
  parseAmount,
  type EventType,
  type LedgerDirection,
  type LedgerEntry,
} from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { groupCounterparts, type Counterpart } from '../../lib/counterparts';
import { DEMO_LEDGER, DEMO_LEDGER_PHOTOS } from '../../lib/demo';
import { photoUrl } from '../../lib/photo';
import { NamePicker, sameNameCount } from '../../components/NamePicker';
import { LedgerSheetTools } from '../../components/LedgerSheetTools';

/** 장부: 확인된 신고는 자동 저장, 그 외(온데이를 안 쓴 행사 포함)는 직접 기록 */
export function LedgerPage() {
  const [params, setParams] = useSearchParams();
  const { data: entries, reload } = useQuery(async () => {
    if (!supabase) return DEMO_LEDGER;
    const { data, error } = await supabase.from('ledger_entries').select('*').order('event_date', { ascending: false, nullsFirst: false });
    if (error) throw error;
    return data as LedgerEntry[];
  }, []);
  // 내가 낸 결혼식의 대표 사진 (행사 뒤, 주최 측이 올린 경우만)
  const { data: photos } = useQuery(async (): Promise<Record<string, string>> => {
    if (!supabase) return DEMO_LEDGER_PHOTOS;
    const { data } = await supabase.rpc('get_my_ledger_photos');
    return Object.fromEntries(((data ?? []) as Array<{ entry_id: string; cover_photo_path: string }>).map((r) => [r.entry_id, r.cover_photo_path]));
  }, []);
  const [viewing, setViewing] = useState<{ src: string; title: string } | null>(null);
  const [editing, setEditing] = useState<LedgerEntry | 'new' | null>(params.get('new') ? 'new' : null);
  const [q, setQ] = useState('');
  const counterparts = useMemo(() => groupCounterparts(entries ?? []), [entries]);

  const list = (entries ?? []).filter((e) => !q || e.counterpart_name.includes(q) || e.group_label?.includes(q) || e.memo?.includes(q));
  const sum = (d: LedgerDirection) => list.filter((e) => e.direction === d).reduce((s, e) => s + (e.amount ?? 0), 0);

  async function remove(e: LedgerEntry) {
    if (!supabase) return alert('예시 화면이라 지워지지 않아요.');
    if (!confirm(`${e.counterpart_name} 기록을 삭제할까요?`)) return;
    await requireSupabase().from('ledger_entries').delete().eq('id', e.id);
    void reload();
  }

  function close() {
    setEditing(null);
    if (params.get('new')) setParams({}, { replace: true });
    void reload();
  }

  return (
    <main className="page">
      <h1>장부</h1>
      <button className="btn btn-primary btn-block" onClick={() => setEditing('new')} style={{ marginBottom: 'var(--space-4)' }}>
        다른 행사에 낸 돈 기록하기
      </button>
      <LedgerSheetTools entries={entries ?? []} onImported={() => void reload()} />
      {editing && <EntryForm key={editing === 'new' ? 'new' : editing.id} entry={editing === 'new' ? null : editing} counterparts={counterparts} onDone={close} />}
      <div className="card">
        <p style={{ margin: 0 }}>
          준 금액 <b>{formatWon(sum('given'))}</b> · 받은 금액 <b>{formatWon(sum('received'))}</b>
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          금액란이 숫자인 기록만 합계에 들어갑니다.
        </p>
      </div>
      <input className="input" placeholder="이름·관계·메모로 찾기" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 'var(--space-4)' }} />
      <ul className="list">
        {list.map((e) => (
          <li key={e.id}>
            {photos?.[e.id] && (
              <button
                type="button"
                aria-label={`${e.counterpart_name} 행사 대표 사진 크게 보기`}
                onClick={() => setViewing({ src: photoUrl(photos[e.id])!, title: e.counterpart_name })}
                style={{ padding: 0, border: 0, background: 'none', flex: 'none', cursor: 'pointer' }}
              >
                <img src={photoUrl(photos[e.id])!} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
              </button>
            )}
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
      {viewing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${viewing.title} 대표 사진`}
          onClick={() => setViewing(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 50, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 'var(--space-4)' }}
        >
          <img src={viewing.src} alt={`${viewing.title} 대표 사진`} style={{ maxWidth: '100%', maxHeight: '80vh', borderRadius: 8 }} />
          <button className="btn" style={{ marginTop: 'var(--space-4)' }} onClick={() => setViewing(null)}>
            닫기
          </button>
        </div>
      )}
    </main>
  );
}

const QUICK_AMOUNTS = [50000, 100000, 200000];
const QUICK_TYPES: EventType[] = ['wedding', 'funeral', 'first_birthday'];

/**
 * 기록 입력. 처음엔 꼭 필요한 것만(누구에게 · 얼마 · 무슨 행사), 나머지는 "더 적기"에 접어 둔다.
 * 날짜는 오늘, 방향은 "내가 줌", 행사는 결혼으로 미리 채운다.
 */
function EntryForm({ entry, counterparts, onDone }: { entry: LedgerEntry | null; counterparts: Counterpart[]; onDone: () => void }) {
  const { session } = useAuth();
  const [direction, setDirection] = useState<LedgerDirection>(entry?.direction ?? 'given');
  const [name, setName] = useState(entry?.counterpart_name ?? '');
  const [picked, setPicked] = useState<Counterpart | null>(null);
  const [phone, setPhone] = useState(entry?.counterpart_phone ?? '');
  const [amountText, setAmountText] = useState(entry?.amount?.toString() ?? '');
  const [gift, setGift] = useState(entry?.gift_note ?? '');
  const [eventType, setEventType] = useState<EventType | ''>(entry ? (entry.event_type ?? '') : 'wedding');
  const [date, setDate] = useState(entry ? (entry.event_date ?? '') : kstDateKey(new Date()));
  const [group, setGroup] = useState(entry?.group_label ?? '');
  const [memo, setMemo] = useState(entry?.memo ?? '');
  const [more, setMore] = useState(!!entry);
  const [error, setError] = useState<string | null>(null);

  // 고르지 않고 입력한 이름이 장부의 다른 사람과 같으면 관계로 구분해야 한다 (수정 중인 본인 기록은 제외)
  const others = entry ? counterparts.filter((c) => !c.entries.some((x) => x.id === entry.id)) : counterparts;
  const dupes = picked ? 0 : sameNameCount(name, others);
  const needGroup = dupes > 0 && !group.trim();
  const amount = parseAmount(amountText);

  function pick(c: Counterpart | null) {
    setPicked(c);
    if (c) {
      setName(c.name);
      setGroup(c.group ?? '');
      setPhone(c.phone ?? '');
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (amount == null && !gift.trim()) return setError('금액이나 선물 중 하나는 입력해 주세요.');
    if (needGroup) return setError(`장부에 같은 이름(${name.trim()})이 있어요. 같은 분이면 목록에서 고르고, 다른 분이면 관계를 적어 주세요.`);
    const row = {
      direction,
      counterpart_name: name.trim(),
      counterpart_phone: phone ? normalizePhone(phone) : null,
      ...(picked ? { counterpart_profile_id: picked.profileId } : {}),
      amount,
      gift_note: gift.trim() || null,
      event_type: eventType || null,
      event_date: date || null,
      group_label: group.trim() || null,
      memo: memo.trim() || null,
    };
    if (!supabase) {
      alert('예시 화면이라 저장되지 않아요.');
      return onDone();
    }
    const sb = requireSupabase();
    const { error } = entry
      ? await sb.from('ledger_entries').update(row).eq('id', entry.id)
      : await sb.from('ledger_entries').insert({ ...row, owner_id: session!.user.id });
    if (error) return setError('저장하지 못했습니다.');
    onDone();
  }

  return (
    <form className="card" onSubmit={save} style={{ marginBottom: 'var(--space-4)' }}>
      <div className="chips field">
        <button type="button" className="chip" aria-pressed={direction === 'given'} onClick={() => setDirection('given')}>
          내가 냄
        </button>
        <button type="button" className="chip" aria-pressed={direction === 'received'} onClick={() => setDirection('received')}>
          내가 받음
        </button>
      </div>

      <NamePicker name={name} picked={picked} counterparts={others} onName={setName} onPick={pick} />

      {(dupes > 0 || (!picked && group)) && !more && (
        <label className="field">
          <span>관계 {dupes > 0 && <b style={{ color: 'var(--status-warn)' }}>(같은 이름이 있어 구분이 필요해요)</b>}</span>
          <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="예: 회사, 대학 동기, 친척" />
        </label>
      )}

      <label className="field">
        <span>얼마</span>
        <input className="input" inputMode="numeric" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="예: 10만" />
        <div className="chips" style={{ marginTop: 'var(--space-2)' }}>
          {QUICK_AMOUNTS.map((a) => (
            <button key={a} type="button" className="chip" aria-pressed={amount === a} onClick={() => setAmountText(String(a))}>
              {a / 10000}만 원
            </button>
          ))}
        </div>
      </label>

      <div className="field">
        <span>무슨 행사</span>
        <div className="chips">
          {QUICK_TYPES.map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={eventType === t} onClick={() => setEventType(t)}>
              {EVENT_TYPE_META[t].label}
            </button>
          ))}
          <select
            className="input"
            aria-label="다른 행사"
            style={{ width: 'auto', minHeight: 'var(--touch-min)' }}
            value={QUICK_TYPES.includes(eventType as EventType) ? '' : eventType}
            onChange={(e) => setEventType(e.target.value as EventType | '')}
          >
            <option value="">그 외</option>
            {EVENT_TYPES.filter((t) => !QUICK_TYPES.includes(t)).map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!more ? (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setMore(true)}>
          날짜 {date === kstDateKey(new Date()) ? '오늘' : date || '없음'} · 더 적기 (관계, 전화번호, 선물, 메모)
        </button>
      ) : (
        <>
          <label className="field">
            <span>날짜</span>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>관계 {dupes > 0 && <b style={{ color: 'var(--status-warn)' }}>(같은 이름이 있어 구분이 필요해요)</b>}</span>
            <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="예: 회사, 대학 동기, 친척" />
          </label>
          <label className="field">
            <span>전화번호 (선택)</span>
            <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="field">
            <span>현금이 아닌 것 (선택)</span>
            <input className="input" value={gift} onChange={(e) => setGift(e.target.value)} placeholder="예: 선물 — 약 5만 원 상당" />
          </label>
          <label className="field">
            <span>메모 (선택)</span>
            <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </label>
        </>
      )}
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
