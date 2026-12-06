import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { EVENT_TYPES, EVENT_TYPE_META, eventTypeLabel, kstDateKey, type EventType } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';

/** 갔다 온 일정일 때: 마음을 어떻게 전했는지 */
export type GiveMethod = 'none' | 'transfer' | 'in_person';
const GIVE_METHODS: Array<{ value: GiveMethod; label: string }> = [
  { value: 'none', label: '아직 안 함' },
  { value: 'transfer', label: '계좌 이체' },
  { value: 'in_person', label: '직접 냄' },
];

/**
 * 지인 경조사 적기 (별도 화면, /host/calendar/new?date=YYYY-MM-DD)
 *  - 종류 '기타'는 직접 입력
 *  - 오늘이거나 지난 날짜면 '마음은 어떻게 전했나요?' (기본: 아직 안 함)
 *  ※ 이체·직접 냄을 장부에 어떻게 남길지는 결정 전. 지금은 달력 일정만 저장한다.
 */
export function GoingFormPage() {
  const { session } = useAuth();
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
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const attended = date <= today;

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
    setError(null);
    const label = eventTypeLabel(type, customType);
    const title = `${who.trim()}님 ${label}`;
    const giveText = attended && method !== 'none' ? `\n마음 전한 방법: ${GIVE_METHODS.find((m) => m.value === method)!.label}` : '';

    if (!supabase) {
      alert(`예시 화면이라 저장되지 않아요.\n달력에 남을 일정: ${title}${giveText}`);
      return leave();
    }
    setSaving(true);
    const { error } = await requireSupabase()
      .from('calendar_items')
      .insert({
        owner_id: session!.user.id,
        title,
        counterpart_name: who.trim(),
        event_type: type,
        mode: EVENT_TYPE_META[type].defaultMode,
        starts_at: new Date(`${date}T${time || '00:00'}:00+09:00`).toISOString(),
        all_day: !time,
        venue_name: venue.trim() || null,
        memo: memo.trim() || null,
      });
    setSaving(false);
    if (error) return setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    leave();
  }

  return (
    <main className="page">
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

        {attended && (
          <fieldset className="field give-method">
            <legend>마음은 어떻게 전했나요?</legend>
            <div className="chips" role="group" aria-label="마음 전한 방법">
              {GIVE_METHODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  className="chip"
                  aria-pressed={method === m.value}
                  onClick={() => setMethod(m.value)}
                >
                  {m.label}
                </button>
              ))}
            </div>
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
