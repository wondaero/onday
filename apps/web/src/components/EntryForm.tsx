import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { BIRTHDAY_NOTE, EVENT_TYPES, EVENT_TYPE_META, formatPhone, kstDateKey, normalizePhone, parseAmount, type EventType, type LedgerDirection, type LedgerEntry } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { requireSupabase, supabase } from '../lib/supabase';
import { NamePicker } from './NamePicker';
import { MERGE_NOTE_MAX, MERGE_NOTE_SAME_PHONE, fillPhone, findPersonByPhone, saveLocalEntry, searchPeople, type PickedPerson } from '../lib/people';
import { LOCAL } from '../lib/mode';
import { linkLocalItem } from '../lib/local';
import { useDebounced } from '../lib/useDebounced';
import { useQuery } from '../lib/useQuery';
import { Sheet } from './Sheet';
import { CategoryPicker } from './CategoryPicker';
import { AmountInput } from './AmountInput';

/** 번호는 같은데 이름이 다를 때: 같은 분(그 지인에 합치기 + 메모) / 다른 분(따로 저장) */
type SamePhoneChoice = { same: true; note: string } | { same: false };

/** 알림의 '마음 적기'로 열었을 때: 그 지인 경조사 일정에서 미리 채우고, 저장하면 일정과 연결한다 */
export interface RecordItem {
  id: string;
  name: string;
  eventType: EventType | null;
  /** YYYY-MM-DD (KST) */
  date: string;
  contactId: string | null;
}

/** 받은 기록이 속한 내 경조사 */
export interface RecordEvent {
  id: string;
  type: EventType;
  /** YYYY-MM-DD (KST) */
  date: string;
  title: string;
}

const QUICK_AMOUNTS = [50000, 100000, 200000];

/**
 * 기록 입력. 처음엔 꼭 필요한 것만(누구에게 · 금액 · 무슨 행사), 나머지는 "더 적기"에 접어 둔다.
 * 날짜는 오늘, 방향은 "내가 줌", 행사는 결혼으로 미리 채운다.
 */
export function EntryForm({
  entry,
  initialPicked = null,
  onDone,
  onDelete,
  fuzzy = false,
  event,
  item,
  onDismiss,
}: {
  entry: LedgerEntry | null;
  /** 일정에서 연 마음 적기: 일정에 이어진 지인 */
  initialPicked?: PickedPerson | null;
  onDone: () => void;
  onDelete?: () => void;
  fuzzy?: boolean;
  /** 내 경조사 안에서 받은 기록 적기: 행사·날짜는 그 행사 것으로 고정 */
  event?: RecordEvent;
  /** 지인 경조사 일정의 마음 적기 */
  item?: RecordItem;
  /** 일정에서 열었을 때 '안 했어요' */
  onDismiss?: () => void;
}) {
  const { session, profile } = useAuth();
  // 내가 주최일 때는 경조사가 단위(받은 기록은 그 행사 안에서), 내가 하객일 때는 사람이 단위(낸 기록)
  const direction: LedgerDirection = entry?.direction ?? (event ? 'received' : 'given');
  const [name, setName] = useState(entry?.counterpart_name ?? item?.name ?? '');
  // 일정이 지인과 연결돼 있으면 그 지인을 미리 고른다
  const [picked, setPicked] = useState<PickedPerson | null>(initialPicked);
  const [phone, setPhone] = useState(entry?.counterpart_phone ?? initialPicked?.phone ?? '');
  const [amountText, setAmountText] = useState(entry?.amount?.toString() ?? '');
  const [gift, setGift] = useState(entry?.gift_note ?? '');
  const [eventType, setEventType] = useState<EventType | ''>(entry ? (entry.event_type ?? '') : (event?.type ?? item?.eventType ?? 'wedding'));
  const [customType, setCustomType] = useState(entry?.custom_type ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(entry?.category_id ?? null);
  const [date, setDate] = useState(entry ? (entry.event_date ?? '') : event ? event.date : item ? item.date : fuzzy ? '' : kstDateKey(new Date()));
  // 날짜 정확도: 정확히 / 그달쯤 / 그해쯤 / 몰라요
  const [when, setWhen] = useState<When>(entry ? (entry.event_date ? entry.date_precision : 'unknown') : fuzzy ? 'unknown' : 'day');
  const [amountUnknown, setAmountUnknown] = useState(entry ? entry.amount == null && !entry.gift_note : fuzzy);
  const [needsCheck, setNeedsCheck] = useState(entry ? entry.needs_check : fuzzy);
  const [group, setGroup] = useState(entry?.group_label ?? initialPicked?.group ?? '');
  const [memo, setMemo] = useState(entry?.memo ?? '');
  const [more, setMore] = useState(!!entry || fuzzy);
  const [error, setError] = useState<string | null>(null);
  const [phoneChecked, setPhoneChecked] = useState(false);
  // 같은 번호·다른 이름 확인 창 (저장할 때 서버에서 찾은 그 번호의 지인)
  const [askOwner, setAskOwner] = useState<PickedPerson | null>(null);
  // 받은 마음(내 경조사 하객 명단)은 지인 목록에서 고르지 않고 타이핑으로만: 같은 이름이 있으면 저장할 때 한 번 묻는다
  const [askSameName, setAskSameName] = useState<PickedPerson[] | null>(null);
  const [mergeNote, setMergeNote] = useState(MERGE_NOTE_SAME_PHONE);

  // 전화번호: 새로 적거나 바꾼 번호는 "확인했어요"를 받아야 저장 (틀린 번호는 엉뚱한 가입자와 이어진다)
  const phoneDigits = normalizePhone(phone);
  const phoneValid = /^0\d{8,10}$/.test(phoneDigits);
  const origPhone = picked?.phone ?? entry?.counterpart_phone ?? '';
  const phoneIsNew = !!phoneDigits && phoneDigits !== origPhone;
  // 고치는 기록의 지인은 '다른 사람'에서 뺀다
  const selfId = entry?.contact_id ?? null;
  // 번호 주인 (적는 동안 안내용. 저장할 때 서버에 다시 묻는다)
  const dPhone = useDebounced(phoneValid ? phoneDigits : '');
  const ownerQ = useQuery(() => (dPhone ? findPersonByPhone(dPhone, selfId) : Promise.resolve(null)), [dPhone, selfId]);
  const phoneOwner = ownerQ.data && ownerQ.data.id !== picked?.id ? ownerQ.data : undefined;

  // 고르지 않고 입력한 이름이 장부의 다른 사람과 같으면 저장할 때 한 번 묻는다 (수정 중인 본인 기록은 제외).
  // 번호 없이는 프로그램이 같은 사람이라고 정하지 않는다: 같은 분이면 목록에서 고르고, 아니면 새 지인으로
  const typeOnly = direction === 'received';
  const dName = useDebounced(picked || typeOnly ? '' : name.trim());
  const searchQ = useQuery(() => (dName ? searchPeople(dName) : Promise.resolve([])), [dName]);
  const matches = (searchQ.data ?? []).filter((c) => c.id !== selfId);
  const dupes = picked || !name.trim() ? 0 : matches.filter((c) => c.name.trim() === name.trim()).length;
  const amount = parseAmount(amountText);

  function pick(c: PickedPerson | null) {
    setPicked(c);
    if (c) {
      setName(c.name);
      setGroup(c.group ?? '');
      setPhone(c.phone ?? '');
    }
  }

  // 닫기 전에 저장 여부를 묻기 위해: 처음 연 때의 값과 비교한다
  const snapshot = JSON.stringify([name, picked?.id ?? null, phone, amountText, gift, eventType, customType, categoryId, date, when, amountUnknown, needsCheck, group, memo]);
  const [initial] = useState(snapshot);
  const dirty = snapshot !== initial;
  const [askClose, setAskClose] = useState(false);
  const close = () => (dirty ? setAskClose(true) : onDone());

  function save(e: FormEvent) {
    e.preventDefault();
    void commit(null);
  }

  async function commit(choice: SamePhoneChoice | null, nameChoice: PickedPerson | 'new' | null = null) {
    setError(null);
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (amount == null && !gift.trim() && !amountUnknown) return setError("금액을 적거나 '금액 몰라요'를 눌러 주세요.");
    const eventDate = when === 'unknown' ? null : when === 'year' ? (date ? `${date.slice(0, 4)}-01-01` : null) : when === 'month' ? (date ? `${date.slice(0, 7)}-01` : null) : date || null;
    if (when !== 'unknown' && !eventDate) return setError("날짜를 고르거나 '몰라요'를 눌러 주세요.");
    if (phoneDigits && !phoneValid) return setError('전화번호를 다시 확인해 주세요. 예: 010-1234-5678');
    if (phoneIsNew && !phoneChecked) return setError("전화번호가 맞는지 확인하고 '번호 확인했어요'에 표시해 주세요.");
    // 번호가 같은데 이름이 다르면 프로그램이 정하지 않고 묻는다 (새 기록, 목록에서 고르지 않았을 때).
    // 적는 동안 찾은 결과는 늦을 수 있어 저장할 때 서버에 다시 묻는다
    let owner: PickedPerson | null = choice ? askOwner : null;
    if (!choice && !entry && !picked && phoneValid) {
      try {
        const o = await findPersonByPhone(phoneDigits, null);
        if (o && o.name.trim() !== name.trim()) return setAskOwner(o);
      } catch {
        return setError('잠시 뒤 다시 저장해 주세요.');
      }
    }
    setAskOwner(null);
    // 타이핑만 하는 받은 마음: 번호 없이 적었고 같은 이름의 지인이 있으면 누구인지 묻는다 (번호 없는 동명이인은 프로그램이 묶지 않는다)
    if (typeOnly && !nameChoice && !entry && !picked && !phoneDigits && !(choice?.same)) {
      try {
        const same = (await searchPeople(name.trim(), 10)).filter((c) => c.id !== selfId && c.name.trim() === name.trim());
        if (same.length) return setAskSameName(same);
      } catch {
        return setError('잠시 뒤 다시 저장해 주세요.');
      }
    }
    setAskSameName(null);
    // 번호를 적었으면 번호로 정해지므로 이름이 같아도 묻지 않는다 (번호가 다르면 다른 사람)
    if (dupes > 0 && !entry && !phoneDigits && !window.confirm(`지인 중에 같은 이름(${name.trim()})이 있어요.\n같은 분이면 [취소]를 누르고 이름 아래 목록에서 골라 주세요.\n다른 분이면 [확인]을 누르면 새 지인으로 저장해요.`)) return;
    const row = {
      direction,
      counterpart_name: name.trim(),
      counterpart_phone: phoneDigits || null,
      ...(picked ? { counterpart_profile_id: picked.profileId } : {}),
      // 목록에서 고른 분이면 그 지인에 바로 연결 (안 고르면 DB가 번호로 찾고, 번호가 없으면 새 지인)
      ...(picked
        ? { contact_id: picked.id }
        : item?.contactId
          ? { contact_id: item.contactId }
          : choice?.same && owner
            ? { contact_id: owner.id }
            : nameChoice && nameChoice !== 'new'
              ? { contact_id: nameChoice.id }
              : {}),
      amount: amountUnknown ? null : amount,
      gift_note: gift.trim() || null,
      event_type: eventType || null,
      custom_type: eventType === 'other' ? customType.trim().slice(0, CUSTOM_TYPE_MAX) || null : null,
      category_id: eventType === 'other' ? categoryId : null,
      event_date: eventDate,
      date_precision: when === 'unknown' ? 'day' : when,
      // 금액·선물을 모르면 확인 필요로 남긴다 (DB 제약과 같음)
      needs_check: needsCheck || ((amountUnknown || amount == null) && !gift.trim()),
      group_label: group.trim() || null,
      memo: memo.trim() || null,
      ...(event && !entry ? { event_id: event.id } : {}),
    };
    if (!supabase && LOCAL) {
      // 로그인 없이 이용: 기기에 저장
      const saved = saveLocalEntry(row, {
        entryId: entry?.id,
        newContact: !!(owner && choice && !choice.same),
        merge: choice?.same && owner ? { name: name.trim(), group: group.trim() || null, note: choice.note.trim().slice(0, MERGE_NOTE_MAX) || null } : null,
      });
      if (!saved) return setError('이 기기의 저장 공간이 부족해 저장하지 못했어요.');
      if (!entry && item) linkLocalItem(item.id, saved.id);
      return onDone();
    }
    if (!supabase) {
      alert(choice?.same ? `예시 화면이라 저장되지 않아요.\n(실제로는 ${owner?.name}님 기록에 합치고 메모를 남겨요)` : '예시 화면이라 저장되지 않아요.');
      return onDone();
    }
    const sb = requireSupabase();
    if (owner && choice && !choice.same) {
      // 다른 분: 지인을 먼저 만들어 연결 (안 그러면 DB가 같은 번호로 보고 '같은 번호 확인' 표시를 단다)
      const c = await sb.from('contacts').insert({ owner_id: session!.user.id, name: name.trim().slice(0, 40), group_label: group.trim().slice(0, 20) || null }).select('id').single();
      if (c.error) return setError('저장하지 못했습니다.');
      Object.assign(row, { contact_id: (c.data as { id: string }).id });
    }
    if (!entry && item) {
      // 일정에서 연 마음 적기: 기록을 넣고 일정에 연결 (연결돼야 알림의 '마음 적기'가 사라진다)
      const ins = await sb.from('ledger_entries').insert({ ...row, owner_id: session!.user.id }).select('id').single();
      if (ins.error) return setError('저장하지 못했습니다.');
      const link = await sb.from('calendar_items').update({ ledger_entry_id: (ins.data as { id: string }).id }).eq('id', item.id);
      if (link.error) return setError("기록은 저장했지만 일정과 연결하지 못했어요. 알림의 '마음 기록'이 남아 있어도 다시 적지 말고 잠시 뒤 새로 고쳐 주세요.");
      return onDone();
    }
    const { error } = entry
      ? await sb.from('ledger_entries').update(row).eq('id', entry.id)
      : await sb.from('ledger_entries').insert({ ...row, owner_id: session!.user.id });
    if (error) return setError('저장하지 못했습니다.');
    // 같은 분으로 합쳤으면 '누구를(적은 이름) 언제 왜' 남긴다 (지인 탭의 '합친 기록')
    if (choice?.same && owner) {
      await sb.from('contact_merges').insert({
        owner_id: session!.user.id, contact_id: owner.id, merged_name: name.trim().slice(0, 40),
        merged_group: group.trim().slice(0, 20) || null, note: choice.note.trim().slice(0, MERGE_NOTE_MAX) || null,
      });
    }
    // 같은 분의 다른 기록에 번호가 없으면 같이 채운다
    if (phoneIsNew && phoneValid) {
      const cid = picked?.id ?? selfId;
      if (cid) await fillPhone(cid, phoneDigits).catch(() => {});
    }
    onDone();
  }

  return (
    <form className="card" onSubmit={save} style={{ marginBottom: 'var(--space-4)' }}>
      {event && <p className="small muted" style={{ marginTop: 0 }}>{event.title}에서 받은 마음</p>}
      <NamePicker label={direction === 'received' ? '누구에게서' : '누구에게'} name={name} picked={picked} matches={typeOnly ? [] : matches} onName={setName} onPick={pick} />

      {(dupes > 0 || (!picked && group)) && !more && (
        <label className="field">
          <span>관계 {dupes > 0 && <b style={{ color: 'var(--status-warn)' }}>(같은 이름이 있어요. 같은 분이면 위 목록에서 골라 주세요)</b>}</span>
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
        <span>금액</span>
        <AmountInput
          value={amountUnknown ? '' : amountText}
          disabled={amountUnknown}
          onChange={setAmountText}
          placeholder={amountUnknown ? '금액 모름' : '예: 10만'}
        />
        <div className="chips" style={{ marginTop: 'var(--space-2)' }}>
          {QUICK_AMOUNTS.map((a) => (
            <button
              key={a}
              type="button"
              className="chip chip-sm"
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
            className="chip chip-sm"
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

      {!event && (
      <div className="field">
        <span>무슨 행사</span>
        <div className="chips">
          {EVENT_TYPES.map((t) => (
            <button key={t} type="button" className="chip chip-sm" aria-pressed={eventType === t} onClick={() => setEventType(t)}>
              {EVENT_TYPE_META[t].label}
            </button>
          ))}
        </div>
        {eventType === 'other' && (
          <div style={{ marginTop: 'var(--space-2)' }}>
            <CategoryPicker
              value={categoryId}
              valueName={customType}
              onChange={(c) => {
                setCategoryId(c?.id ?? null);
                setCustomType(c?.name ?? '');
              }}
            />
            {/생일|생신/.test(customType) && <p className="small muted" style={{ margin: 'var(--space-2) 0 0' }}>{BIRTHDAY_NOTE}</p>}
          </div>
        )}
      </div>
      )}

      {!more ? (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setMore(true)}>
          {event ? '더 기록하기 (관계, 선물, 메모)' : `날짜 ${when === 'unknown' ? '모름' : when !== 'day' ? '대략' : date === kstDateKey(new Date()) ? '오늘' : date || '없음'} · 더 기록하기 (관계, 선물, 메모)`}
        </button>
      ) : (
        <>
          {!event && (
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
          )}
          <label className="field">
            <span>관계 {dupes > 0 && <b style={{ color: 'var(--status-warn)' }}>(같은 이름이 있어요. 같은 분이면 위 목록에서 골라 주세요)</b>}</span>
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
      <label className="check-row">
        <input type="checkbox" checked={needsCheck} onChange={(e) => setNeedsCheck(e.target.checked)} />
        <span>기억이 흐려요 · 나중에 확인할래요</span>
      </label>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {/* 주 버튼은 오른쪽, 두 버튼 너비는 같게 */}
      <div className="row btn-pair">
        <button type="button" className="btn" onClick={close}>
          닫기
        </button>
        <button className="btn btn-primary">저장</button>
      </div>
      {onDismiss && (
        <button type="button" className="btn btn-ghost btn-block" onClick={onDismiss}>
          가지 않았거나 안 했어요
        </button>
      )}
      {onDelete && (
        <button type="button" className="btn btn-ghost btn-danger btn-block" onClick={onDelete}>
          이 기록 삭제
        </button>
      )}
      {askClose && (
        <Sheet title="적은 내용을 저장할까요?" onClose={() => setAskClose(false)}>
          <p style={{ marginTop: 0 }} className="muted">
            저장하지 않고 닫으면 이번에 적거나 고친 내용은 사라져요.
          </p>
          <div className="row btn-pair">
            <button type="button" className="btn" onClick={onDone}>
              저장 안 하고 닫기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAskClose(false);
                void commit(null);
              }}
            >
              저장
            </button>
          </div>
        </Sheet>
      )}
      {askOwner && (
        <Sheet title="같은 번호가 있어요" onClose={() => setAskOwner(null)}>
          <p style={{ marginTop: 0 }}>
            이 번호({formatPhone(phoneDigits)})는 지인 <b>{askOwner.name}</b>
            {askOwner.group ? `(${askOwner.group})` : ''}님 번호로 적혀 있어요. 지금 적은 <b>{name.trim()}</b>님과 같은 분인가요?
          </p>
          <p className="small muted">개명·별명이면 같은 분, 가족이 같이 쓰는 번호거나 번호를 잘못 적었으면 다른 분이에요.</p>
          <label className="field">
            <span>합치는 이유 (선택)</span>
            <input className="input" value={mergeNote} maxLength={MERGE_NOTE_MAX} onChange={(e) => setMergeNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} placeholder="예: 개명하심" />
            <small className="muted">같은 분이면 {askOwner.name}님 기록에 합치고, 지인 탭 '합친 기록'에 이 메모가 남아요. 나만 봐요.</small>
          </label>
          <div className="stack">
            <button type="button" className="btn btn-primary btn-block" onClick={() => void commit({ same: true, note: mergeNote })}>
              같은 분이에요 · 합치기
            </button>
            <button type="button" className="btn btn-block" onClick={() => void commit({ same: false })}>
              다른 분이에요 · 따로 저장
            </button>
          </div>
        </Sheet>
      )}
      {askSameName && (
        <Sheet title="같은 이름의 지인이 있어요" onClose={() => setAskSameName(null)}>
          <p style={{ marginTop: 0 }}>
            지인 목록에 <b>{name.trim()}</b>님이 {askSameName.length > 1 ? `${askSameName.length}분 ` : ''}있어요. 같은 분인가요?
          </p>
          <p className="small muted">번호가 없으면 이름만으로는 같은 분인지 알 수 없어서 여쭤봐요.</p>
          <div className="stack">
            {askSameName.map((c) => (
              <button key={c.id} type="button" className="btn btn-block" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => void commit(null, c)}>
                <span>
                  같은 분이에요 · <b>{c.name}</b>
                  {c.group ? ` (${c.group})` : ''}
                  {c.phone ? ` · 끝번호 ${c.phone.slice(-4)}` : ''} · 기록 {c.count}건
                </span>
              </button>
            ))}
            <button type="button" className="btn btn-primary btn-block" onClick={() => void commit(null, 'new')}>
              다른 분이에요 · 새로 저장
            </button>
          </div>
        </Sheet>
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
          보낸 마음에 적은 번호는, 그분이 온데이 회원이고 연동을 켜 두었다면 <b>내 이름으로 '연동할까요?' 요청</b>이 가요(그분이 '모두 연동'이면 바로 연동). 받은 마음에 적은 번호로는 요청이 가지 않아요. 번호가 틀리면 <b>모르는 사람에게 내 이름이 보일 수 있으니</b> 꼭 확인해 주세요.
        </small>
      ) : (
        <small className="muted">
          번호는 내 장부에만 저장돼요. 연동을 '알리지 않음'으로 해 두어 아무에게도 알려지지 않아요. <Link to="/me/links">설정</Link>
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
            {matchingOn && <span className="small"> (보낸 마음이면, 이분이 연동을 켜 두었을 때 내 이름이 보이는 요청이 가는 것에 동의해요)</span>}
          </span>
        </label>
      )}
    </div>
  );
}

type When = 'day' | 'month' | 'year' | 'unknown';
const CUSTOM_TYPE_MAX = 20;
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
          <button key={w} type="button" className="chip chip-sm" aria-pressed={when === w} onClick={() => setWhen(w)}>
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

