import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { EVENT_TYPES, EVENT_TYPE_META, TERMS, eventTypeLabel, kstDateKey, parseAmount, type EventType } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';

/** 마음을 어떻게 전했는지. 앞으로 있을 일정은 미리 이체만 고를 수 있다 */
export type GiveMethod = 'none' | 'transfer' | 'in_person';
const QUICK = [50000, 100000];
const GIVE_METHODS: Array<{ value: GiveMethod; label: string }> = [
  { value: 'none', label: '아직 안 함' },
  { value: 'transfer', label: '계좌 이체' },
  { value: 'in_person', label: '직접 냄' },
];

/**
 * 지인 경조사 적기 (별도 화면, /host/calendar/new?date=YYYY-MM-DD)
 *  - 종류 '기타'는 직접 입력
 *  - 마음 전한 방법: 아직 안 함(기본) / 계좌 이체 / 직접 냄(오늘·지난 날짜만)
 *  - 이체·직접 냄이면 금액(또는 선물) 필수 → 일정 + 장부 '냄'을 add_calendar_item 하나로 저장
 *  - 아직 안 함이면 일정만. 행사 뒤 알림의 '얼마 하셨어요?'가 다시 묻는다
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
  const [method, setMethod] = useState<GiveMethod>('none');
  const [amountText, setAmountText] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [gift, setGift] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const attended = date <= today;
  const methods = GIVE_METHODS.filter((m) => attended || m.value !== 'in_person');
  // 날짜를 앞으로로 바꾸면 '직접 냄'은 고를 수 없으므로 되돌린다
  const effMethod: GiveMethod = !attended && method === 'in_person' ? 'none' : method;
  const mode = EVENT_TYPE_META[type].defaultMode;
  const money = TERMS[mode].money;
  const amount = parseAmount(amountText);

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
    const paid = effMethod !== 'none';
    if (paid && !isGift && amount == null) return setError(`${money} 금액을 적어 주세요. 기억나지 않으면 '아직 안 함'으로 두세요.`);
    if (paid && isGift && !gift.trim()) return setError('어떤 선물이었는지 적어 주세요.');
    setError(null);
    const label = eventTypeLabel(type, customType);
    const title = `${who.trim()}님 ${label}`;
    const what = isGift ? gift.trim() : `${(amount ?? 0).toLocaleString('ko-KR')}원`;

    if (!supabase) {
      const methodLabel = isGift ? '선물' : GIVE_METHODS.find((m) => m.value === effMethod)!.label;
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
      p_method: paid ? effMethod : null,
      p_amount: paid && !isGift ? amount : null,
      p_gift_note: paid && isGift ? gift.trim() : null,
    });
    setSaving(false);
    if (error) return setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    leave();
  }

  return (
    <main className="page" data-mode={mode}>
      <p className="small">
        <Link to="/host" onClick={(e) => (e.preventDefault(), leave())}>
          ‹ 달력
        </Link>
      </p>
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

        <fieldset className="field give-method">
          <legend>{attended ? '마음은 어떻게 전했나요?' : '미리 보냈나요?'}</legend>
          <div className="chips" role="group" aria-label="마음 전한 방법">
            {methods.map((m) => (
              <button key={m.value} type="button" className="chip" aria-pressed={effMethod === m.value} onClick={() => setMethod(m.value)}>
                {m.label}
              </button>
            ))}
          </div>
          {effMethod !== 'none' && (
            <div className="give-amount">
              {isGift ? (
                <label className="field">
                  <span>어떤 선물</span>
                  <input className="input" value={gift} onChange={(e) => setGift(e.target.value)} placeholder="예: 화환, 냉장고 — 약 30만 원 상당" maxLength={60} autoFocus />
                </label>
              ) : (
                <label className="field">
                  <span>{money}</span>
                  <input className="input" inputMode="numeric" value={amountText} onChange={(e) => (setAmountText(e.target.value), setError(null))} placeholder="예: 10만" autoFocus />
                </label>
              )}
              {!isGift && (
                <div className="chips">
                  {QUICK.map((a) => (
                    <button key={a} type="button" className="chip" aria-pressed={amount === a} onClick={() => setAmountText(String(a))}>
                      {a / 10000}만 원
                    </button>
                  ))}
                </div>
              )}
              {!isGift && amount != null && <p className="small muted give-amount-read">{amount.toLocaleString('ko-KR')}원</p>}
              <button type="button" className="link-btn small" onClick={() => setIsGift(!isGift)}>
                {isGift ? '돈으로 적기' : '돈이 아니라 선물이었어요'}
              </button>
            </div>
          )}
        </fieldset>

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
