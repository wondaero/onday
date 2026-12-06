import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CloseButton, Sheet, useBackToClose } from '../../components/Sheet';
import {
  EVENT_TYPES,
  EVENT_TYPE_META,
  describeHistoryForOwner,
  formatWon,
  giveMethodLabel,
  kstDateKey,
  formatPhone,
  normalizePhone,
  parseAmount,
  type EventType,
  type LedgerDirection,
  type Contact,
  type LedgerEntry,
} from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { groupCounterparts, personSummary, type Counterpart } from '../../lib/counterparts';
import { DEMO_LEDGER, DEMO_LEDGER_NOTES, DEMO_LEDGER_PHOTOS } from '../../lib/demo';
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
  // 지인 목록의 이름·관계 (합치기·이름 고치기 반영). 장부를 다시 불러올 때 같이
  const { data: contacts } = useQuery(async (): Promise<Contact[]> => {
    if (!supabase) return [];
    const { data } = await supabase.from('contacts').select('*');
    return (data ?? []) as Contact[];
  }, [entries]);
  // 내가 낸 결혼식의 대표 사진 (행사 뒤, 주최 측이 올린 경우만)
  const { data: photos } = useQuery(async (): Promise<Record<string, string>> => {
    if (!supabase) return DEMO_LEDGER_PHOTOS;
    const { data } = await supabase.rpc('get_my_ledger_photos');
    return Object.fromEntries(((data ?? []) as Array<{ entry_id: string; cover_photo_path: string }>).map((r) => [r.entry_id, r.cover_photo_path]));
  }, []);
  // 그 행사 화면에서 남긴 '나만 보는 메모'
  const { data: notes } = useQuery(async (): Promise<Record<string, string>> => {
    if (!supabase) return DEMO_LEDGER_NOTES;
    const { data } = await supabase.rpc('get_my_ledger_notes');
    return Object.fromEntries(((data ?? []) as Array<{ entry_id: string; note: string }>).map((r) => [r.entry_id, r.note]));
  }, []);
  const [viewing, setViewing] = useState<{ src: string; title: string } | null>(null);
  const [editing, setEditing] = useState<LedgerEntry | 'new' | 'fuzzy' | null>(params.get('new') ? 'new' : null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'people' ? 'people' : 'entries'));
  const setView = (v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  };
  const [person, setPerson] = useState<string | null>(null);
  const counterparts = useMemo(() => groupCounterparts(entries ?? [], { contacts: contacts ?? [] }), [entries, contacts]);
  // 번호도 없고 가입자 연결도 없는 분: 나중에 가입해도 자동으로 이어지지 않는다
  const unlinked = counterparts.filter((c) => !c.phone && !c.profileId);
  const unlinkedIds = new Set(unlinked.flatMap((c) => c.entries.map((e) => e.id)));

  const list = (entries ?? []).filter(
    (e) => matchesFilter(e, filter, unlinkedIds) && (!q || searchText(e).includes(q.trim())),
  );
  const needCheckCount = (entries ?? []).filter((e) => e.needs_check).length;
  // 사람별: 거르기·검색을 통과한 기록만 사람 단위로 묶는다 (같은 사람 판정은 counterparts.ts)
  const people = useMemo(() => {
    const ids = new Set(list.map((e) => e.id));
    return counterparts
      .map((c) => ({ ...c, entries: c.entries.filter((e) => ids.has(e.id)) }))
      .filter((c) => c.entries.length > 0)
      .sort((a, b) => (b.lastDate ?? '').localeCompare(a.lastDate ?? ''));
  }, [counterparts, list]);
  const openPerson = people.find((c) => c.key === person) ?? counterparts.find((c) => c.key === person) ?? null;
  const sum = (d: LedgerDirection) => list.filter((e) => e.direction === d).reduce((s, e) => s + (e.amount ?? 0), 0);

  async function remove(e: LedgerEntry) {
    if (!supabase) return alert('예시 화면이라 지워지지 않아요.');
    if (!confirm(`${e.counterpart_name} 기록을 삭제할까요?`)) return;
    const { error } = await requireSupabase().from('ledger_entries').delete().eq('id', e.id);
    if (error) return alert('삭제하지 못했습니다. 다시 시도해 주세요.');
    close();
  }

  function close() {
    setEditing(null);
    if (params.get('new')) setParams({}, { replace: true });
    void reload();
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1>장부</h1>
        <div className="seg ledger-seg" role="group" aria-label="장부 보기 방식">
          <button type="button" aria-pressed={view === 'entries'} onClick={() => setView('entries')}>
            기록별
          </button>
          <button type="button" aria-pressed={view === 'people'} onClick={() => setView('people')}>
            사람별
          </button>
        </div>
      </div>
      <button className="btn btn-primary btn-block" onClick={() => setEditing('new')} style={{ marginBottom: 'var(--space-2)' }}>
        다른 행사에 낸 돈 기록하기
      </button>
      <button className="btn btn-ghost btn-block" onClick={() => setEditing('fuzzy')} style={{ marginBottom: 'var(--space-4)' }}>
        날짜·금액 몰라도 기억나는 것만 적기
      </button>
      <LedgerSheetTools entries={entries ?? []} onImported={() => void reload()} />
      {editing && (
        <EntryForm
          key={typeof editing === 'string' ? editing : editing.id}
          entry={typeof editing === 'string' ? null : editing}
          fuzzy={editing === 'fuzzy'}
          counterparts={counterparts}
          onDone={close}
          onDelete={typeof editing === 'string' ? undefined : () => void remove(editing)}
        />
      )}
      <div className="card stat-pair">
        <div>
          <span className="small muted">낸 금액</span>
          <strong>{formatWon(sum('given'))}</strong>
        </div>
        <div>
          <span className="small muted">받은 금액</span>
          <strong>{formatWon(sum('received'))}</strong>
        </div>
        <p className="small muted">금액이 숫자로 적힌 기록만 더했어요.</p>
      </div>
      <input className="input" type="search" placeholder="이름·관계·메모로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips filter-chips" role="group" aria-label="장부 거르기">
        {(
          [
            ['all', '전체', null],
            ['given', '냄', null],
            ['received', '받음', null],
            ['check', '확인 필요', needCheckCount],
            ['nophone', '번호 없음', unlinkedIds.size],
          ] as Array<[Filter, string, number | null]>
        ).map(([f, label, n]) => (
          <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {label}
            {n != null && <span className="chip-count">{n}</span>}
          </button>
        ))}
      </div>
      {/* 거르기별 한 줄 도움말 (예전 안내 상자 대신) */}
      {filter === 'check' && <p className="small" style={{ margin: '0 0 var(--space-2)' }}>기억이 흐려 적어 둔 기록이에요. 생각나면 눌러서 날짜·금액을 채우고 '확인 필요'를 풀어 주세요.</p>}
      {filter === 'nophone' && <p className="small" style={{ margin: '0 0 var(--space-2)' }}>번호를 채워 두면 그분이 온데이에 가입했을 때 서로 이어질 수 있어요.</p>}
      {(filter !== 'all' || q) && (
        <p className="small muted" style={{ margin: '0 0 var(--space-2)' }}>
          {list.length}건 · 위 합계도 거른 기록 기준이에요.{' '}
          <button type="button" className="btn btn-ghost small" style={{ minHeight: 0, padding: 0 }} onClick={() => { setFilter('all'); setQ(''); }}>
            모두 보기
          </button>
        </p>
      )}
      {view === 'people' ? (
        <ul className="list">
          {people.map((c) => (
            <li key={c.key}>
              <button type="button" className="row-main" onClick={() => setPerson(c.key)} aria-label={`${c.name} 주고받은 기록 보기`}>
                <span className="row-title">
                  <b>{c.name}</b>
                  {c.group && <span className="badge">{c.group}</span>}
                  {c.profileId && <span className="badge badge-brand">가입</span>}
                </span>
                <span className="small">{personSummary(c.entries)}</span>
                {c.entries[0] && <span className="small muted">최근 · {describeHistoryForOwner(latest(c.entries))}</span>}
              </button>
              <span className="row-chevron" aria-hidden="true">›</span>
            </li>
          ))}
        </ul>
      ) : (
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
            <button type="button" className="row-main" onClick={() => setEditing(e)} aria-label={`${e.counterpart_name} 기록 고치기`}>
              <span className="row-title">
                <b>{e.counterpart_name}</b>
                {e.group_label && <span className="badge">{e.group_label}</span>}
                {e.needs_check && <span className="badge badge-warn">확인 필요</span>}
                {e.counterpart_profile_id && <span className="badge badge-brand" title="그분이 허락해 계정과 이어졌어요">가입</span>}
              </span>
              <span className="small">
                {describeHistoryForOwner(e)}
                {giveMethodLabel(e) && ` · ${giveMethodLabel(e)}`}
              </span>
              {e.memo && <span className="small muted">{e.memo}</span>}
              {notes?.[e.id] && <span className="small private-note">나만 보는 메모 · {notes[e.id]}</span>}
            </button>
            <span className="row-chevron" aria-hidden="true">›</span>
          </li>
        ))}
      </ul>
      )}
      {(view === 'people' ? people.length : list.length) === 0 && entries && (
        <p className="muted">{entries.length ? '조건에 맞는 기록이 없어요.' : '아직 기록이 없어요.'}</p>
      )}
      {openPerson && (
        <PersonSheet
          person={openPerson}
          notes={notes ?? {}}
          onClose={() => setPerson(null)}
          onEdit={(e) => {
            setPerson(null);
            setEditing(e);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}
      {viewing && <PhotoViewer src={viewing.src} title={viewing.title} onClose={() => setViewing(null)} />}
    </main>
  );
}

/** 대표 사진 크게 보기: ✕ · 바깥 누르기 · 뒤로 가기로 닫기 */
function PhotoViewer({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  useBackToClose(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label={`${title} 대표 사진`} className="photo-viewer" onClick={onClose}>
      <div className="photo-viewer-close">
        <CloseButton onClose={onClose} tone="dark" />
      </div>
      <img src={src} alt={`${title} 대표 사진`} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

const QUICK_AMOUNTS = [50000, 100000, 200000];
const QUICK_TYPES: EventType[] = ['wedding', 'funeral', 'first_birthday'];

/**
 * 기록 입력. 처음엔 꼭 필요한 것만(누구에게 · 얼마 · 무슨 행사), 나머지는 "더 적기"에 접어 둔다.
 * 날짜는 오늘, 방향은 "내가 줌", 행사는 결혼으로 미리 채운다.
 */
function EntryForm({ entry, counterparts, onDone, onDelete, fuzzy = false }: { entry: LedgerEntry | null; counterparts: Counterpart[]; onDone: () => void; onDelete?: () => void; fuzzy?: boolean }) {
  const { session, profile } = useAuth();
  const [direction, setDirection] = useState<LedgerDirection>(entry?.direction ?? 'given');
  const [name, setName] = useState(entry?.counterpart_name ?? '');
  const [picked, setPicked] = useState<Counterpart | null>(null);
  const [phone, setPhone] = useState(entry?.counterpart_phone ?? '');
  const [amountText, setAmountText] = useState(entry?.amount?.toString() ?? '');
  const [gift, setGift] = useState(entry?.gift_note ?? '');
  const [eventType, setEventType] = useState<EventType | ''>(entry ? (entry.event_type ?? '') : 'wedding');
  const [date, setDate] = useState(entry ? (entry.event_date ?? '') : fuzzy ? '' : kstDateKey(new Date()));
  // 날짜 정확도: 정확히 / 그달쯤 / 그해쯤 / 몰라요
  const [when, setWhen] = useState<When>(entry ? (entry.event_date ? entry.date_precision : 'unknown') : fuzzy ? 'unknown' : 'day');
  const [amountUnknown, setAmountUnknown] = useState(entry ? entry.amount == null && !entry.gift_note : fuzzy);
  const [needsCheck, setNeedsCheck] = useState(entry ? entry.needs_check : fuzzy);
  const [group, setGroup] = useState(entry?.group_label ?? '');
  const [memo, setMemo] = useState(entry?.memo ?? '');
  const [more, setMore] = useState(!!entry || fuzzy);
  const [error, setError] = useState<string | null>(null);
  const [phoneChecked, setPhoneChecked] = useState(false);

  // 전화번호: 새로 적거나 바꾼 번호는 "확인했어요"를 받아야 저장 (틀린 번호는 엉뚱한 가입자와 이어진다)
  const phoneDigits = normalizePhone(phone);
  const phoneValid = /^0\d{8,10}$/.test(phoneDigits);
  const origPhone = picked?.phone ?? entry?.counterpart_phone ?? '';
  const phoneIsNew = !!phoneDigits && phoneDigits !== origPhone;
  const phoneOwner = phoneValid ? counterparts.find((c) => c.phone === phoneDigits && c.key !== picked?.key && !c.entries.some((x) => x.id === entry?.id)) : undefined;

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
    if (amount == null && !gift.trim() && !amountUnknown) return setError("금액을 적거나 '금액 몰라요'를 눌러 주세요.");
    const eventDate = when === 'unknown' ? null : when === 'year' ? (date ? `${date.slice(0, 4)}-01-01` : null) : when === 'month' ? (date ? `${date.slice(0, 7)}-01` : null) : date || null;
    if (when !== 'unknown' && !eventDate) return setError("날짜를 고르거나 '몰라요'를 눌러 주세요.");
    if (phoneDigits && !phoneValid) return setError('전화번호를 다시 확인해 주세요. 예: 010-1234-5678');
    if (phoneIsNew && !phoneChecked) return setError("전화번호가 맞는지 확인하고 '번호 확인했어요'에 표시해 주세요.");
    if (needGroup) return setError(`장부에 같은 이름(${name.trim()})이 있어요. 같은 분이면 목록에서 고르고, 다른 분이면 관계를 적어 주세요.`);
    const row = {
      direction,
      counterpart_name: name.trim(),
      counterpart_phone: phoneDigits || null,
      ...(picked ? { counterpart_profile_id: picked.profileId } : {}),
      // 목록에서 고른 분이면 그 지인에 바로 연결 (안 고르면 DB가 이름·번호로 찾아 연결)
      ...(picked?.contactId ? { contact_id: picked.contactId } : {}),
      amount: amountUnknown ? null : amount,
      gift_note: gift.trim() || null,
      event_type: eventType || null,
      event_date: eventDate,
      date_precision: when === 'unknown' ? 'day' : when,
      // 금액·선물을 모르면 확인 필요로 남긴다 (DB 제약과 같음)
      needs_check: needsCheck || ((amountUnknown || amount == null) && !gift.trim()),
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
    // 같은 분의 다른 기록에 번호가 없으면 같이 채운다
    if (phoneIsNew && phoneValid) {
      const same = (picked ?? counterparts.find((c) => c.entries.some((x) => x.id === entry?.id)))?.entries.filter((x) => !x.counterpart_phone && x.id !== entry?.id) ?? [];
      if (same.length) await sb.from('ledger_entries').update({ counterpart_phone: phoneDigits }).in('id', same.map((x) => x.id));
    }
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

      <PhoneField
        phone={phone}
        setPhone={(v) => {
          setPhone(v);
          setPhoneChecked(false);
        }}
        valid={phoneValid}
        isNew={phoneIsNew}
        checked={phoneChecked}
        setChecked={setPhoneChecked}
        conflictName={phoneOwner?.name}
        matchingOn={supabase ? !!profile?.phone_matching : true}
      />

      <label className="field">
        <span>얼마</span>
        <input
          className="input"
          inputMode="numeric"
          value={amountUnknown ? '' : amountText}
          disabled={amountUnknown}
          onChange={(e) => setAmountText(e.target.value)}
          placeholder={amountUnknown ? '금액 모름' : '예: 10만'}
        />
        <div className="chips" style={{ marginTop: 'var(--space-2)' }}>
          {QUICK_AMOUNTS.map((a) => (
            <button
              key={a}
              type="button"
              className="chip"
              aria-pressed={!amountUnknown && amount === a}
              onClick={() => {
                setAmountUnknown(false);
                setAmountText(String(a));
              }}
            >
              {a / 10000}만 원
            </button>
          ))}
          <button
            type="button"
            className="chip"
            aria-pressed={amountUnknown}
            onClick={() => {
              setAmountUnknown((v) => !v);
              if (!amountUnknown) setNeedsCheck(true);
            }}
          >
            금액 몰라요
          </button>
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
          날짜 {when === 'unknown' ? '모름' : when !== 'day' ? '대략' : date === kstDateKey(new Date()) ? '오늘' : date || '없음'} · 더 적기 (관계, 선물, 메모)
        </button>
      ) : (
        <>
          <WhenField
            when={when}
            setWhen={(w) => {
              setWhen(w);
              if (w !== 'day') setNeedsCheck(true);
              if (w === 'year' && !date) setDate(`${new Date().getFullYear()}-01-01`);
            }}
            date={date}
            setDate={setDate}
          />
          <label className="field">
            <span>관계 {dupes > 0 && <b style={{ color: 'var(--status-warn)' }}>(같은 이름이 있어 구분이 필요해요)</b>}</span>
            <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="예: 회사, 대학 동기, 친척" />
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
      <label className="row field" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <input type="checkbox" checked={needsCheck} onChange={(e) => setNeedsCheck(e.target.checked)} style={{ width: 24, height: 24, flex: 'none' }} />
        <span>기억이 흐려요 · 나중에 확인할래요</span>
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
      {onDelete && (
        <button type="button" className="btn btn-ghost btn-danger btn-block" onClick={onDelete}>
          이 기록 삭제
        </button>
      )}
    </form>
  );
}

/**
 * 전화번호: 선택이지만 눈에 띄게. 적으면 그분이 나중에 가입했을 때 장부가 그 계정과 자동으로 이어진다.
 * 틀린 번호는 다른 가입자와 이어질 수 있으므로 새로 적은 번호는 크게 다시 보여 주고 확인을 받는다.
 */
function PhoneField({
  phone, setPhone, valid, isNew, checked, setChecked, conflictName, matchingOn,
}: {
  phone: string; setPhone: (v: string) => void; valid: boolean; isNew: boolean; checked: boolean; setChecked: (v: boolean) => void; conflictName?: string; matchingOn: boolean;
}) {
  return (
    <div className="field">
      <label>
        <span>전화번호 (선택, 꼭 확인)</span>
        <input className="input" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="010-1234-5678" />
      </label>
      {matchingOn ? (
        <small className="muted">
          '번호로 서로 찾기'가 켜져 있어요. 그분도 켜 두었다면 <b>내 이름으로 '이어질까요?' 요청</b>이 가고, 그분이 허락하면 이어져요. 번호가 틀리면 <b>모르는 사람에게 내 이름이 보일 수 있으니</b> 꼭 확인해 주세요.
        </small>
      ) : (
        <small className="muted">
          번호는 내 장부에만 저장돼요. '번호로 서로 찾기'가 꺼져 있어 아무에게도 알려지지 않아요. <Link to="/me/links">설정</Link>
        </small>
      )}
      {conflictName && (
        <small style={{ color: 'var(--status-warn)', display: 'block' }}>이 번호는 장부에 '{conflictName}'(으)로도 적혀 있어요. 같은 분인지 확인해 주세요.</small>
      )}
      {isNew && valid && (
        <label className="row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} style={{ width: 24, height: 24, flex: 'none' }} />
          <span>
            <b style={{ fontSize: 'var(--text-lg)' }}>{formatPhone(phone)}</b> 번호 확인했어요
            {matchingOn && <span className="small"> (이분이 켜 두었다면 내 이름이 보이는 요청이 가는 것에 동의해요)</span>}
          </span>
        </label>
      )}
    </div>
  );
}

type When = 'day' | 'month' | 'year' | 'unknown';
const WHEN_LABEL: Record<When, string> = { day: '정확히', month: '그달쯤', year: '그해쯤', unknown: '몰라요' };
const YEARS = Array.from({ length: 60 }, (_, i) => new Date().getFullYear() - i);

/** 날짜: 정확히 / 그달쯤 / 그해쯤 / 몰라요 */
function WhenField({ when, setWhen, date, setDate }: { when: When; setWhen: (w: When) => void; date: string; setDate: (d: string) => void }) {
  const year = date.slice(0, 4) || String(new Date().getFullYear());
  return (
    <div className="field">
      <span>언제</span>
      <div className="chips" role="group" aria-label="날짜를 얼마나 아는지">
        {(Object.keys(WHEN_LABEL) as When[]).map((w) => (
          <button key={w} type="button" className="chip" aria-pressed={when === w} onClick={() => setWhen(w)}>
            {WHEN_LABEL[w]}
          </button>
        ))}
      </div>
      <div style={{ marginTop: 'var(--space-2)' }}>
        {when === 'day' && <input className="input" type="date" aria-label="날짜" value={date} onChange={(e) => setDate(e.target.value)} />}
        {when === 'month' && <input className="input" type="month" aria-label="연월" value={date.slice(0, 7)} onChange={(e) => setDate(e.target.value ? `${e.target.value}-01` : '')} />}
        {when === 'year' && (
          <select className="input" aria-label="연도" value={year} onChange={(e) => setDate(`${e.target.value}-01-01`)} onFocus={() => !date && setDate(`${year}-01-01`)}>
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}년쯤
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

type Filter = 'all' | 'given' | 'received' | 'check' | 'nophone';
type View = 'entries' | 'people';
const VIEW_KEY = 'onday.ledgerView';

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at;
const latest = (list: LedgerEntry[]) => list.reduce((a, b) => (dateOf(b) > dateOf(a) ? b : a));

/** '냄 2번 · 15만 원 / 받음 1번 · 5만 원' (금액을 모르는 기록은 횟수에만 센다) */

/** 한 사람과 주고받은 기록: 최근 것부터. 누르면 그 기록 고치기 */
function PersonSheet({
  person,
  notes,
  onClose,
  onEdit,
}: {
  person: Counterpart;
  notes: Record<string, string>;
  onClose: () => void;
  onEdit: (e: LedgerEntry) => void;
}) {
  const sorted = [...person.entries].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  return (
    <Sheet
      title={
        <>
          {person.name}
          {person.group && <span className="badge" style={{ marginLeft: 'var(--space-2)', verticalAlign: 'middle' }}>{person.group}</span>}
        </>
      }
      onClose={onClose}
    >
      <p className="small" style={{ margin: '0 0 var(--space-3)' }}>
        {personSummary(person.entries)}
        {person.phone && <span className="muted"> · {formatPhone(person.phone)}</span>}
      </p>
      <ul className="list person-history">
        {sorted.map((e) => (
          <li key={e.id} data-mode={e.event_type === 'funeral' ? 'condolence' : undefined}>
            <button type="button" className="row-main" onClick={() => onEdit(e)} aria-label={`${describeHistoryForOwner(e)} 기록 고치기`}>
              <span className="row-title">
                <span className={`badge ${e.direction === 'given' ? 'badge-brand' : ''}`}>{e.direction === 'given' ? '냄' : '받음'}</span>
                <b>{describeHistoryForOwner(e).replace(/ · .*$/, '')}</b>
                {e.needs_check && <span className="badge badge-warn">확인 필요</span>}
              </span>
              <span className="small">
                {e.amount != null ? formatWon(e.amount) : (e.gift_note ?? '금액 모름')}
                {giveMethodLabel(e) && ` · ${giveMethodLabel(e)}`}
              </span>
              {e.memo && <span className="small muted">{e.memo}</span>}
              {notes[e.id] && <span className="small private-note">나만 보는 메모 · {notes[e.id]}</span>}
            </button>
            <span className="row-chevron" aria-hidden="true">›</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function matchesFilter(e: LedgerEntry, f: Filter, unlinkedIds: Set<string>): boolean {
  if (f === 'given' || f === 'received') return e.direction === f;
  if (f === 'check') return e.needs_check;
  if (f === 'nophone') return unlinkedIds.has(e.id);
  return true;
}

/** 검색 대상: 이름·관계·메모·선물, 그리고 '확인 필요'·'금액 모름' 같은 상태 글자도 찾히게 */
function searchText(e: LedgerEntry): string {
  return [
    e.counterpart_name,
    e.group_label,
    e.memo,
    e.gift_note,
    e.needs_check ? '확인 필요' : '',
    e.amount == null && !e.gift_note ? '금액 모름' : '',
    describeHistoryForOwner(e),
  ]
    .filter(Boolean)
    .join(' ');
}
