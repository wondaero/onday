import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { EVENT_TYPES, EVENT_TYPE_META, TERMS, eventTypeLabel, kstDateKey, readWonKorean, type EventType } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';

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
const withCommas = (d: string) => (d ? Number(d).toLocaleString('ko-KR') : '');

/**
 * 지인 경조사 적기 (별도 화면, /host/calendar/new?date=YYYY-MM-DD)
 *  - 종류 '기타'는 직접 입력
 *  - 기본은 미정(일정만). [+ 마음 전달]을 누르면 그때 금액(축의금·부의금) 또는 선물과 방법을 묻는다
 *    지난 행사: 계좌 이체 / 직접 전달 / 기타(직접 적기) 중 꼭 고름. 앞으로 있을 행사: 미리 계좌 이체로 기록
 *  - 적었으면 금액(또는 선물) 필수 → 일정 + 장부 '냄'을 add_calendar_item 하나로 저장
 *  - 미정이면 일정만. 행사 뒤 알림의 '얼마 하셨어요?'가 다시 묻는다
 */
export function GoingFormPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = kstDateKey(new Date());
  const [date, setDate] = useState(() => {
    const d = params.get('date');
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today;
  });
  const [who, setWho] = useState('');
  const [type, setType] = useState<EventType>('wedding');
  const [customType, setCustomType] = useState('');
  const [time, setTime] = useState('');
  const [venue, setVenue] = useState('');
  const [memo, setMemo] = useState('');
  const [giving, setGiving] = useState(false); // false = 미정
  const [method, setMethod] = useState<GiveMethod | null>(null);
  const [otherNote, setOtherNote] = useState('');
  const [amountText, setAmountText] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [gift, setGift] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const attended = date <= today;
  // 앞으로 있을 행사는 미리 이체한 것으로. 지난 행사는 사용자가 고른 것
  const effMethod: GiveMethod | null = !giving ? null : attended ? method : 'transfer';
  const mode = EVENT_TYPE_META[type].defaultMode;
  const money = TERMS[mode].money;
  const amount = amountText ? Number(amountText) : null; // amountText는 숫자만

  // 달력에서 열었으면 뒤로(달력이 그대로), 주소로 바로 들어왔으면 달력으로
  const leave = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/host', { replace: true });
  };

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!who.trim()) return setError('누구의 경조사인지 적어 주세요.');
    if (type === 'other' && !customType.trim()) return setError('어떤 경조사인지 적어 주세요. 예: 승진, 집들이');
    if (!date) return setError('날짜를 골라 주세요.');
    const paid = giving;
    if (paid && !isGift && amount == null) return setError(`${money} 금액을 적어 주세요. 기억나지 않으면 [빼기]를 눌러 두세요.`);
    if (paid && !isGift && !effMethod) return setError('어떻게 전했는지 골라 주세요.');
    if (paid && !isGift && effMethod === 'other' && !otherNote.trim()) return setError('어떻게 전했는지 적어 주세요. 예: 동생 편에 전달');
    if (paid && isGift && !gift.trim()) return setError('어떤 선물이었는지 적어 주세요.');
    setError(null);
    const label = eventTypeLabel(type, customType);
    const title = `${who.trim()}님 ${label}`;
    const what = isGift ? gift.trim() : `${(amount ?? 0).toLocaleString('ko-KR')}원`;

    if (!supabase) {
      const methodLabel = isGift ? '선물' : effMethod === 'other' ? otherNote.trim() : (GIVE_METHODS.find((m) => m.value === effMethod)?.label ?? '');
      alert(`예시 화면이라 저장되지 않아요.\n달력: ${title}${paid ? `\n장부: ${who.trim()} · ${what} 냄 (${methodLabel})` : ''}`);
      return leave();
    }
    setSaving(true);
    const { error } = await requireSupabase().rpc('add_calendar_item', {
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
      p_method_note: paid && effMethod === 'other' ? otherNote.trim() : null,
      p_amount: paid && !isGift ? amount : null,
      p_gift_note: paid && isGift ? gift.trim() : null,
    });
    setSaving(false);
    if (error) return setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    leave();
  }

  return (
    <main className="page" data-mode={mode}>
      <h1>지인 경조사 적기</h1>

      <form onSubmit={save} noValidate>
        <label className="field">
          <span>누구의 경조사</span>
          <input className="input" value={who} onChange={(e) => setWho(e.target.value)} placeholder="예: 박지훈" maxLength={40} autoComplete="off" />
        </label>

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

        <label className="field">
          <span>종류</span>
          <select className="input" value={type} onChange={(e) => setType(e.target.value as EventType)}>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'other' ? '기타 (직접 입력)' : EVENT_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </label>
        {type === 'other' && (
          <label className="field">
            <span>어떤 경조사</span>
            <input
              className="input"
              value={customType}
              onChange={(e) => setCustomType(e.target.value)}
              placeholder="예: 승진, 집들이, 퇴임"
              maxLength={20}
              autoFocus
            />
          </label>
        )}

        <label className="field">
          <span>장소 (선택)</span>
          <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={60} />
        </label>

        <label className="field">
          <span>메모 (선택)</span>
          <textarea className="input" rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} placeholder="예: 회사 동기, 축가 부탁받음" />
        </label>

        {!giving ? (
          <button type="button" className="btn btn-block give-open" onClick={() => setGiving(true)}>
            + 마음 전달
          </button>
        ) : (
          <fieldset className="field give-method" aria-labelledby="give-title">
            <div className="give-head">
              <span className="give-title" id="give-title">마음 전달</span>
              <button
                type="button"
                className="link-btn small"
                onClick={() => {
                  setGiving(false);
                  setMethod(null);
                  setAmountText('');
                  setOtherNote('');
                  setGift('');
                  setIsGift(false);
                  setError(null);
                }}
              >
                빼기
              </button>
            </div>
            {isGift ? (
              <label className="field">
                <span className="give-sub">어떤 선물</span>
                <input className="input" value={gift} onChange={(e) => setGift(e.target.value)} placeholder="예: 화환, 냉장고 — 약 30만 원 상당" maxLength={60} autoFocus />
              </label>
            ) : (
              <>
                <label className="give-sub" htmlFor="give-amount">
                  {money}
                </label>
                <input
                  id="give-amount"
                  className="input"
                  inputMode="numeric"
                  value={withCommas(amountText)}
                  onChange={(e) => (setAmountText(digitsOnly(e.target.value)), setError(null))}
                  placeholder="100,000"
                  autoFocus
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
            <button type="button" className="link-btn small" onClick={() => setIsGift(!isGift)}>
              {isGift ? '돈으로 적기' : '돈이 아니라 선물이었어요'}
            </button>
            {!isGift &&
              (attended ? (
                <>
                  <p className="give-sub">어떻게 전했나요?</p>
                  <div className="chips" role="group" aria-label="낸 방법">
                    {GIVE_METHODS.map((m) => (
                      <button
                        key={m.value}
                        type="button"
                        className="chip"
                        aria-pressed={method === m.value}
                        onClick={() => (setMethod(m.value), setError(null))}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {method === 'other' && (
                    <input
                      className="input give-other"
                      aria-label="어떻게 전했는지"
                      value={otherNote}
                      onChange={(e) => (setOtherNote(e.target.value), setError(null))}
                      placeholder="예: 동생 편에 전달, 카카오페이"
                      maxLength={40}
                      autoFocus
                    />
                  )}
                </>
              ) : (
                <p className="small muted give-sub">아직 행사 전이라, 미리 계좌 이체한 것으로 남아요.</p>
              ))}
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
