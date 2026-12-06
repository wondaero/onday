import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { EVENT_TYPES, EVENT_TYPE_META, formatPhone, kstDateKey, normalizePhone, parseAmount, type EventType, type LedgerDirection, type LedgerEntry } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { requireSupabase, supabase } from '../lib/supabase';
import type { Counterpart } from '../lib/counterparts';
import { NamePicker, sameNameCount } from './NamePicker';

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
const QUICK_TYPES: EventType[] = ['wedding', 'funeral', 'first_birthday'];

/**
 * 기록 입력. 처음엔 꼭 필요한 것만(누구에게 · 얼마 · 무슨 행사), 나머지는 "더 적기"에 접어 둔다.
 * 날짜는 오늘, 방향은 "내가 줌", 행사는 결혼으로 미리 채운다.
 */
export function EntryForm({
  entry,
  counterparts,
  onDone,
  onDelete,
  fuzzy = false,
  event,
  item,
  onDismiss,
}: {
  entry: LedgerEntry | null;
  counterparts: Counterpart[];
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
  const [picked, setPicked] = useState<Counterpart | null>(() => (item?.contactId ? (counterparts.find((c) => c.contactId === item.contactId) ?? null) : null));
  const [phone, setPhone] = useState(entry?.counterpart_phone ?? '');
  const [amountText, setAmountText] = useState(entry?.amount?.toString() ?? '');
  const [gift, setGift] = useState(entry?.gift_note ?? '');
  const [eventType, setEventType] = useState<EventType | ''>(entry ? (entry.event_type ?? '') : (event?.type ?? item?.eventType ?? 'wedding'));
  const [date, setDate] = useState(entry ? (entry.event_date ?? '') : event ? event.date : item ? item.date : fuzzy ? '' : kstDateKey(new Date()));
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

  // 고르지 않고 입력한 이름이 장부의 다른 사람과 같으면 저장할 때 한 번 묻는다 (수정 중인 본인 기록은 제외).
  // 번호 없이는 프로그램이 같은 사람이라고 정하지 않는다: 같은 분이면 목록에서 고르고, 아니면 새 지인으로
  const others = entry ? counterparts.filter((c) => !c.entries.some((x) => x.id === entry.id)) : counterparts;
  const dupes = picked ? 0 : sameNameCount(name, others);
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
    if (dupes > 0 && !entry && !window.confirm(`지인 중에 같은 이름(${name.trim()})이 있어요.\n같은 분이면 [취소]를 누르고 이름 아래 목록에서 골라 주세요.\n다른 분이면 [확인]을 누르면 새 지인으로 저장해요.`)) return;
    const row = {
      direction,
      counterpart_name: name.trim(),
      counterpart_phone: phoneDigits || null,
      ...(picked ? { counterpart_profile_id: picked.profileId } : {}),
      // 목록에서 고른 분이면 그 지인에 바로 연결 (안 고르면 DB가 번호로 찾고, 번호가 없으면 새 지인)
      ...(picked?.contactId ? { contact_id: picked.contactId } : item?.contactId && !picked ? { contact_id: item.contactId } : {}),
      amount: amountUnknown ? null : amount,
      gift_note: gift.trim() || null,
      event_type: eventType || null,
      event_date: eventDate,
      date_precision: when === 'unknown' ? 'day' : when,
      // 금액·선물을 모르면 확인 필요로 남긴다 (DB 제약과 같음)
      needs_check: needsCheck || ((amountUnknown || amount == null) && !gift.trim()),
      group_label: group.trim() || null,
      memo: memo.trim() || null,
      ...(event && !entry ? { event_id: event.id } : {}),
    };
    if (!supabase) {
      alert('예시 화면이라 저장되지 않아요.');
      return onDone();
    }
    const sb = requireSupabase();
    if (!entry && item) {
      // 일정에서 연 마음 적기: 기록을 넣고 일정에 연결 (연결돼야 알림의 '마음 적기'가 사라진다)
      const ins = await sb.from('ledger_entries').insert({ ...row, owner_id: session!.user.id }).select('id').single();
      if (ins.error) return setError('저장하지 못했습니다.');
      const link = await sb.from('calendar_items').update({ ledger_entry_id: (ins.data as { id: string }).id }).eq('id', item.id);
      if (link.error) return setError("기록은 저장했지만 일정과 연결하지 못했어요. 알림의 '마음 적기'가 남아 있어도 다시 적지 말고 잠시 뒤 새로 고쳐 주세요.");
      return onDone();
    }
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
      {event && <p className="small muted" style={{ marginTop: 0 }}>{event.title}에서 받은 기록</p>}
      <NamePicker label={direction === 'received' ? '누구에게서' : '누구에게'} name={name} picked={picked} counterparts={others} onName={setName} onPick={pick} />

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

      {!event && (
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
      )}

      {!more ? (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setMore(true)}>
          {event ? '더 적기 (관계, 선물, 메모)' : `날짜 ${when === 'unknown' ? '모름' : when !== 'day' ? '대략' : date === kstDateKey(new Date()) ? '오늘' : date || '없음'} · 더 적기 (관계, 선물, 메모)`}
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
          '번호로 서로 찾기'가 켜져 있어요. 그분도 켜 두었다면 <b>내 이름으로 '연동할까요?' 요청</b>이 가고, 그분이 허락하면 연동돼요. 번호가 틀리면 <b>모르는 사람에게 내 이름이 보일 수 있으니</b> 꼭 확인해 주세요.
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

