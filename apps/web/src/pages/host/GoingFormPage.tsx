import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { BIRTHDAY_NOTE, EVENT_TYPES, EVENT_TYPE_META, TERMS, eventTypeLabel, kstDateKey, readWonKorean, type EventType } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { LOCAL } from '../../lib/mode';
import { addLocalCalendarItem, saveLocalEntry } from '../../lib/people';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { GroupSelect } from '../../components/GroupSelect';
import { ContactPickerSheet, fetchMyGroups, findSameName, type ContactLite } from '../../components/ContactPicker';
import { AmountInput } from '../../components/AmountInput';
import { CategoryPicker } from '../../components/CategoryPicker';

/** 어떻게 냈는지. 앞으로 있을 일정은 미리 보내는 것이므로 계좌 이체뿐 */
export type GiveMethod = 'transfer' | 'in_person' | 'other';
const QUICK = [50000, 100000];
const GIVE_METHODS: Array<{ value: GiveMethod; label: string }> = [
  { value: 'transfer', label: '계좌 이체' },
  { value: 'in_person', label: '직접 전달' },
  { value: 'other', label: '기타' },
];
/** 입력칸 표시: 숫자만 남겨 세 자리마다 쉼표 (최대 10억 미만) */
const digitsOnly = (v: string) => v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);

/**
 * 지인 경조사 적기 (별도 화면, /host/calendar/new?date=YYYY-MM-DD)
 *  - 종류 '기타'는 직접 입력
 *  - 기본은 미정(일정만). [+ 마음 전달]을 누르면 그때 금액(축의금·부의금) 또는 선물과 방법을 묻는다
 *    먼저 어떻게: 계좌 이체 / 직접 전달 / 기타(직접 적기, 선물 포함). 앞으로 있을 행사는 미리 계좌 이체 / 기타(선물)
 *    그다음 금액: 이체·직접 전달은 필수, 기타는 선택(비우면 적은 글을 선물로 남김)
 *  - 적었으면 금액(또는 선물) 필수 → 일정 + 장부 '냄'을 add_calendar_item 하나로 저장
 *  - 미정이면 일정만. 행사가 지나면 알림 목록에 '마음 적기' 배지가 붙고, 그 줄을 누르면 적는다
 *  - 지인을 등록하는 곳: [지인 찾기] 팝업에서 고를 수 있다(한 분이 결혼식·돌잔치를 따로 치를 수 있으니 같은 지인으로).
 *    팝업을 열 때만 30명씩 불러온다. 화면을 열 때는 관계 이름 목록만 (my_contact_groups).
 *    고르지 않고 적은 이름은 저장할 때 같은 이름이 있는지 한 번 확인한다.
 *    관계는 고르거나 직접 적는다(안 해도 됨). 마음 전달 없이 일정만 적어도 지인 목록에 들어간다 (add_calendar_item이 처리)
 *  - 날짜 몰라요: 이미 다녀온 일로 보고 달력에 넣지 않는다. 마음 전달은 필수, 장부 '냄'만 '확인 필요'로 남긴다
 */
export function GoingFormPage() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [params] = useSearchParams();
  const today = kstDateKey(new Date());
  const [date, setDate] = useState(() => {
    const d = params.get('date');
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today;
  });
  const [who, setWho] = useState('');
  const [picked, setPicked] = useState<ContactLite | null>(null);
  const [group, setGroup] = useState('');
  const [finding, setFinding] = useState(false); // 지인 찾기 팝업
  const { data: groups } = useQuery(fetchMyGroups, []);
  const [type, setType] = useState<EventType>('wedding');
  const [customType, setCustomType] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [dateUnknown, setDateUnknown] = useState(false);
  const [time, setTime] = useState('');
  const [venue, setVenue] = useState('');
  const [memo, setMemo] = useState('');
  const [giving, setGiving] = useState(false); // false = 미정
  const [method, setMethod] = useState<GiveMethod | null>(null);
  const [otherNote, setOtherNote] = useState('');
  const [otherAmount, setOtherAmount] = useState(false); // 기타: [+ 금액 입력]을 눌렀는지
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const attended = dateUnknown || date <= today;
  const amount = amountText ? Number(amountText) : null; // amountText는 숫자만
  // 앞으로 있을 행사: 미리 계좌 이체 / 기타(화환 등 선물). 직접 전달은 다녀온 뒤에만
  const methods = GIVE_METHODS.filter((m) => attended || m.value !== 'in_person');
  const effMethod: GiveMethod | null = !giving ? null : !attended && method === 'in_person' ? null : method;
  // 이체·직접 전달은 금액 칸이 바로. 기타는 [+ 금액 입력]을 눌렀을 때만 (안 누르면 적은 글을 선물로)
  // 앞으로 있을 행사의 기타는 선물만
  const withAmount = effMethod === 'transfer' || effMethod === 'in_person' || (effMethod === 'other' && attended && otherAmount);
  const isGift = effMethod === 'other' && !withAmount;
  const mode = EVENT_TYPE_META[type].defaultMode;
  const money = TERMS[mode].money;

  // 달력에서 열었으면 뒤로(달력이 그대로), 주소로 바로 들어왔으면 달력으로
  const leave = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/host', { replace: true });
  };

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!who.trim()) return setError('누구의 경조사인지 적어 주세요.');
    // 같은 이름이 있으면 한 번 묻는다. 번호 없이는 프로그램이 같은 사람이라고 정하지 않는다 (같은 분이면 지인 찾기에서 고르기)
    if (!picked && (await findSameName(who)).length > 0 &&
      !window.confirm(`지인 중에 같은 이름(${who.trim()})이 있어요.\n같은 분이면 [취소]를 누르고 '지인 목록에서 찾기'로 골라 주세요.\n다른 분이면 [확인]을 누르면 새 지인으로 저장해요.`))
      return;
    if (type === 'other' && !customType.trim()) return setError('어떤 경조사인지 카테고리를 골라 주세요. 없으면 [+ 새 카테고리]로 만들어요.');
    if (!dateUnknown && !date) return setError('날짜를 골라 주세요.');
    if (dateUnknown && !giving) return setError('날짜를 모르면 달력에 넣지 않고 장부에만 남겨요. [+ 마음 전달]로 무엇을 냈는지 적어 주세요.');
    const paid = giving;
    if (paid && !effMethod) return setError('어떻게 전했는지 골라 주세요.');
    if (paid && effMethod === 'other' && !otherNote.trim()) return setError('무엇을 어떻게 전했는지 적어 주세요. 예: 화환');
    if (paid && withAmount && amount == null)
      return setError(
        effMethod === 'other' ? `${money} 금액을 적어 주세요. 선물이었다면 [금액 빼기]를 눌러 주세요.` : `${money} 금액을 적어 주세요. 기억나지 않으면 [빼기]를 눌러 두세요.`,
      );
    setError(null);
    const label = eventTypeLabel(type, customType);
    const title = `${who.trim()}님 ${label}`;
    const what = isGift ? otherNote.trim() : `${(amount ?? 0).toLocaleString('ko-KR')}원`;

    if (!supabase && LOCAL) {
      // 로그인 없이 이용: 기기에 저장 (서버와 같은 규칙)
      const method = paid && effMethod && effMethod !== 'other' ? effMethod : null;
      const methodNote = paid && effMethod === 'other' && !isGift ? otherNote.trim() : null;
      const ok = dateUnknown
        ? !!saveLocalEntry({
            counterpart_name: who.trim(), direction: 'given', amount: isGift ? null : amount, gift_note: isGift ? otherNote.trim() : null,
            event_type: type, event_date: null, contact_id: picked?.id ?? null, group_label: group.trim() || null, method, method_note: methodNote, needs_check: true,
            custom_type: type === 'other' ? customType.trim() : null, category_id: type === 'other' ? categoryId : null,
            memo: [type === 'other' ? label : '', memo.trim(), venue.trim() ? `장소: ${venue.trim()}` : ''].filter(Boolean).join(' · ').slice(0, 300) || null,
          })
        : addLocalCalendarItem({
            title, name: who.trim(), eventType: type, customType: type === 'other' ? customType.trim() : null, categoryId: type === 'other' ? categoryId : null, mode, startsAt: new Date(`${date}T${time || '00:00'}:00+09:00`).toISOString(), allDay: !time,
            venue: venue.trim() || null, memo: memo.trim() || null, contactId: picked?.id ?? null, group: group.trim() || null,
            give: paid ? { amount: isGift ? null : amount, giftNote: isGift ? otherNote.trim() : null, method, methodNote } : null,
          });
      if (!ok) return setError('이 기기의 저장 공간이 부족해 저장하지 못했어요.');
      return leave();
    }
    if (!supabase) {
      const methodLabel = isGift ? '' : effMethod === 'other' ? ` (${otherNote.trim()})` : ` (${GIVE_METHODS.find((m) => m.value === effMethod)?.label ?? ''})`;
      alert(
        `예시 화면이라 저장되지 않아요.\n${dateUnknown ? '날짜 몰라요: 달력에는 넣지 않아요 (확인 필요)' : `달력: ${title}`}${paid ? `\n장부: ${who.trim()} · ${what} 냄${methodLabel}` : ''}`,
      );
      return leave();
    }
    setSaving(true);
    if (dateUnknown) {
      if (!session) return (setSaving(false), setError('로그인이 필요해요.'));
      const note = [type === 'other' ? label : '', memo.trim(), venue.trim() ? `장소: ${venue.trim()}` : ''].filter(Boolean).join(' · ');
      const { error } = await requireSupabase()
        .from('ledger_entries')
        .insert({
          owner_id: session.user.id,
          counterpart_name: who.trim(),
          direction: 'given',
          amount: isGift ? null : amount,
          gift_note: isGift ? otherNote.trim() : null,
          event_type: type,
          custom_type: type === 'other' ? customType.trim() : null,
          category_id: type === 'other' ? categoryId : null,
          event_date: null,
          contact_id: picked?.id ?? null,
          group_label: group.trim() || null,
          method: effMethod && effMethod !== 'other' ? effMethod : null,
          method_note: effMethod === 'other' && !isGift ? otherNote.trim() : null,
          needs_check: true,
          memo: note.slice(0, 300) || null,
        });
      setSaving(false);
      if (error) return setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
      return leave();
    }
    const { data: itemId, error } = await requireSupabase().rpc('add_calendar_item', {
      p_title: title,
      p_counterpart_name: who.trim(),
      p_event_type: type,
      p_mode: mode,
      p_starts_at: new Date(`${date}T${time || '00:00'}:00+09:00`).toISOString(),
      p_all_day: !time,
      p_venue_name: venue.trim() || null,
      p_memo: memo.trim() || null,
      p_give: paid,
      // 기타는 방법을 비우고 메모로. 선물이면 서버가 방법을 비운다
      p_method: paid && effMethod && effMethod !== 'other' ? effMethod : null,
      p_method_note: paid && effMethod === 'other' && !isGift ? otherNote.trim() : null,
      p_amount: paid && !isGift ? amount : null,
      p_gift_note: paid && isGift ? otherNote.trim() : null,
      p_contact_id: picked?.id ?? null,
      p_group_label: group.trim() || null,
    });
    if (!error && type === 'other' && itemId) {
      // add_calendar_item에는 카테고리 칸이 없어 저장 직후 붙인다 (실패해도 제목·종류는 남아 있어 나중에 고칠 수 있다)
      const sb = requireSupabase();
      const { data: item } = await sb.from('calendar_items').update({ category_id: categoryId }).eq('id', itemId as string).select('ledger_entry_id').maybeSingle();
      if (item?.ledger_entry_id)
        await sb.from('ledger_entries').update({ category_id: categoryId, custom_type: customType.trim() }).eq('id', item.ledger_entry_id);
    }
    setSaving(false);
    if (error) return setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    leave();
  }

  return (
    <main className="page" data-mode={mode}>
      <h1>지인 경조사 기록</h1>

      <form onSubmit={save} noValidate>
        <div className="field">
          <label htmlFor="going-who" style={{ display: 'block', fontWeight: 'var(--weight-strong)', marginBottom: 'var(--space-2)' }}>
            누구의 경조사
          </label>
          {picked ? (
            <div className="card picked-contact">
              <div style={{ flex: 1 }}>
                <b>{picked.name}</b> {picked.group_label && <span className="badge">{picked.group_label}</span>}
                <div className="small muted">지인 목록에서 고른 분</div>
              </div>
              <button type="button" className="btn btn-ghost small" onClick={() => (setPicked(null), setWho(''), setGroup(''))}>
                다른 사람
              </button>
            </div>
          ) : (
            <>
              <input
                id="going-who"
                className="input"
                value={who}
                onChange={(e) => setWho(e.target.value)}
                placeholder="예: 홍길동"
                maxLength={40}
                autoComplete="off"
              />
              {/* 보조 동작이라 텍스트 링크. 적던 이름은 팝업 검색어로 넘어간다 */}
              <button type="button" className="link-btn small" onClick={() => setFinding(true)}>
                {who.trim() ? `'${who.trim()}' 지인 목록에서 찾기` : '지인 목록에서 찾기'}
              </button>
            </>
          )}
        </div>
        <GroupSelect
          key={picked?.id ?? 'new'}
          value={group}
          onChange={(v) => (setGroup(v), setError(null))}
          groups={groups ?? []}
          label="관계 (선택)"
        />
        {finding && (
          <ContactPickerSheet
            initialQuery={who}
            onClose={() => setFinding(false)}
            onPick={(c) => {
              setPicked(c);
              setWho(c.name);
              setGroup(c.group_label ?? '');
              setError(null);
              setFinding(false);
            }}
          />
        )}

        {!dateUnknown && (
          <div className="row">
            <label className="field" style={{ flex: 1 }}>
              <span>날짜</span>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span>시간 (선택)</span>
              <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
        )}
        <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minHeight: 'var(--touch-min)' }}>
          <input
            type="checkbox"
            style={{ width: 24, height: 24, flex: 'none', margin: 0 }}
            checked={dateUnknown}
            onChange={(e) => (setDateUnknown(e.target.checked), setError(null), e.target.checked && setGiving(true))}
          />
          <span style={{ margin: 0 }}>날짜 몰라요 (다녀온 곳)</span>
        </label>
        {dateUnknown && <p className="small muted">달력에는 넣지 않고, 보낸 마음만 '확인 필요'로 남겨요. 나중에 날짜를 알면 고칠 수 있어요.</p>}

        <label className="field">
          <span>종류</span>
          <select className="input" value={type} onChange={(e) => setType(e.target.value as EventType)}>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'other' ? '기타 (내 카테고리)' : EVENT_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </label>
        {type === 'other' && (
          <div className="field">
            <span style={{ display: 'block', fontWeight: 'var(--weight-strong)', marginBottom: 'var(--space-2)' }}>어떤 경조사</span>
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

        <label className="field">
          <span>장소 (선택)</span>
          <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={60} />
        </label>

        <label className="field">
          <span>메모 (선택)</span>
          <textarea className="input" rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} placeholder="예: 회사 동기, 축가 부탁받음" />
        </label>

        {!giving && !dateUnknown ? (
          <button type="button" className="btn btn-block give-open" onClick={() => setGiving(true)}>
            + 마음 전달
          </button>
        ) : (
          <fieldset className="field give-method" aria-labelledby="give-title">
            <div className="give-head">
              <span className="give-title" id="give-title">
                마음 전달
              </span>
              {!dateUnknown && (
                <button
                  type="button"
                  className="link-btn small"
                  onClick={() => {
                    setGiving(false);
                    setMethod(null);
                    setAmountText('');
                    setOtherNote('');
                    setOtherAmount(false);
                    setError(null);
                  }}
                >
                  빼기
                </button>
              )}
            </div>
            <p className="give-sub" id="give-how">
              어떻게 전했나요?
            </p>
            <div className="chips" role="group" aria-labelledby="give-how">
              {methods.map((m) => (
                <button key={m.value} type="button" className="chip" aria-pressed={effMethod === m.value} onClick={() => (setMethod(m.value), setError(null))}>
                  {m.value === 'transfer' && !attended ? '미리 계좌 이체' : m.label}
                </button>
              ))}
            </div>
            {effMethod === 'other' && (
              <input
                className="input give-other"
                aria-label="무엇을 어떻게 전했는지"
                value={otherNote}
                onChange={(e) => (setOtherNote(e.target.value), setError(null))}
                placeholder={attended ? '예: 화환, 동생 편에 전달, 카카오페이' : '예: 화환'}
                maxLength={40}
                autoFocus
              />
            )}
            {effMethod === 'other' && attended && !otherAmount && (
              <button type="button" className="btn btn-block give-amount-open" onClick={() => setOtherAmount(true)}>
                + 금액 입력
              </button>
            )}
            {withAmount && (
              <>
                <div className="give-head give-sub">
                  <label htmlFor="give-amount">{money}</label>
                  {effMethod === 'other' && (
                    <button type="button" className="link-btn small" onClick={() => (setOtherAmount(false), setAmountText(''), setError(null))}>
                      금액 빼기
                    </button>
                  )}
                </div>
                <AmountInput
                  id="give-amount"
                  value={amountText}
                  onChange={(v) => (setAmountText(digitsOnly(v)), setError(null))}
                  placeholder="100,000"
                />
                <div className="chips give-quick">
                  {QUICK.map((a) => (
                    <button key={a} type="button" className="chip" aria-pressed={amount === a} onClick={() => setAmountText(String(a))}>
                      {a / 10000}만 원
                    </button>
                  ))}
                </div>
                {amount != null && <p className="small muted give-amount-read">{readWonKorean(amount)}</p>}
              </>
            )}
          </fieldset>
        )}

        {error && (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-block" disabled={saving} style={{ marginTop: 'var(--space-4)' }}>
          {saving ? '저장하는 중…' : '저장'}
        </button>
      </form>
    </main>
  );
}
