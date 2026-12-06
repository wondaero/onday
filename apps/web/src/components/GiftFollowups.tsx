import { useState } from 'react';
import { Link } from 'react-router';
import { EVENT_TYPE_META, TERMS, kstDateKey, parseAmount, type CalendarItem } from '@onday/shared';
import { requireSupabase, supabase } from '../lib/supabase';
import { useQuery } from '../lib/useQuery';
import { DEMO_FOLLOWUPS } from '../lib/demo';

const DAY = 86_400_000;
const QUICK = [50000, 100000];

/** 행사 시작 2시간 뒤부터 30일까지 묻는다 */
async function loadFollowups(): Promise<CalendarItem[]> {
  if (!supabase) return DEMO_FOLLOWUPS;
  const now = Date.now();
  const { data } = await supabase
    .from('calendar_items')
    .select('*')
    .is('ledger_entry_id', null)
    .eq('followup_dismissed', false)
    .lt('starts_at', new Date(now - 2 * 3_600_000).toISOString())
    .gt('starts_at', new Date(now - 30 * DAY).toISOString())
    .order('starts_at', { ascending: false });
  return (data ?? []) as CalendarItem[];
}

function whenLabel(iso: string): string {
  const days = Math.round((Date.parse(kstDateKey(new Date())) - Date.parse(kstDateKey(iso))) / DAY);
  return days <= 0 ? '오늘' : days === 1 ? '어제' : `${days}일 전`;
}

/**
 * 지난 지인 경조사 중 마음 기록이 없는 일정 (행사 2시간 뒤 ~ 30일, '안 했어요'를 누르지 않은 것).
 * 알림 목록에서 '축의금 적기·부의금 적기' 배지로 표시하고, 그 줄을 누르면 금액만 넣어 장부에 기록.
 * 이름·행사 종류·날짜는 달력 일정에서 채운다 (입력을 0에 가깝게).
 */
export function useFollowups() {
  const { data, reload } = useQuery(loadFollowups, []);
  const [hidden, setHidden] = useState<string[]>([]);
  const items = (data ?? []).filter((c) => !hidden.includes(c.id));
  const done = (id: string) => {
    setHidden((h) => [...h, id]);
    if (supabase) void reload();
  };
  return { items, done };
}
export type FollowupsState = ReturnType<typeof useFollowups>;

/**
 * 마음 기록 없음 → 기록 카드 (알림 목록에서 '축의금 적기·부의금 적기' 배지가 붙은 줄을 누르면 연다).
 * '다녀오신 곳'으로 따로 묻지 않는다: 날짜가 지났다고 다녀왔는지는 알 수 없으므로, 사실(기록 없음)만 표시한다.
 */
export function FollowupCard({ item, onDone }: { item: CalendarItem; onDone: () => void }) {
  const terms = TERMS[item.mode];
  const [text, setText] = useState('');
  const [name, setName] = useState(item.counterpart_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = parseAmount(text);
  const typeLabel = item.event_type ? EVENT_TYPE_META[item.event_type].label : '경조사';

  async function save() {
    if (amount == null) return setError('금액을 입력해 주세요. 예: 10만');
    if (!name.trim()) return setError('누구의 경조사인지 이름을 적어 주세요.');
    if (!supabase) {
      alert(`예시 화면이라 저장되지 않아요.\n실제로는 장부에 "${name} · ${typeLabel} · ${amount.toLocaleString('ko-KR')}원 냄"으로 남습니다.`);
      return onDone();
    }
    setBusy(true);
    const { error } = await requireSupabase().rpc('record_calendar_gift', { p_item_id: item.id, p_amount: amount, p_name: name.trim() });
    setBusy(false);
    if (error) return setError('저장하지 못했습니다.');
    onDone();
  }

  async function dismiss() {
    if (supabase) await requireSupabase().from('calendar_items').update({ followup_dismissed: true }).eq('id', item.id);
    onDone();
  }

  return (
    <div className="card followup-card" id={`followup-${item.id}`} data-mode={item.mode}>
      <div className="followup-head">
        <span className="small muted">{whenLabel(item.starts_at)} · {typeLabel}</span>
        <div style={{ fontWeight: 700 }}>{item.title}</div>
      </div>
      <p className="followup-q">{terms.money}은 얼마 하셨어요? 가지 않았거나 안 했다면 [안 했어요]를 눌러 주세요.</p>
      {!item.counterpart_name && (
        <label className="field" style={{ margin: 0 }}>
          <span>누구의 경조사</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 홍길동" />
        </label>
      )}
      <input className="input" inputMode="numeric" aria-label="금액" placeholder="예: 10만" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="chips">
        {QUICK.map((a) => (
          <button key={a} type="button" className="chip" aria-pressed={amount === a} onClick={() => setText(String(a))}>
            {a / 10000}만 원
          </button>
        ))}
      </div>
      {error && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="btn btn-primary" style={{ flex: 1 }} onClick={save} disabled={busy}>
          장부에 기록
        </button>
        <button className="btn" onClick={dismiss}>
          안 했어요
        </button>
      </div>
      <Link className="small muted followup-alt" to="/host/records/new">선물 등 다른 방식이었다면 직접 기록하기</Link>
      {item.event_slug && (
        <Link className="small muted followup-alt" to={`/e/${item.event_slug}`}>
          행사 페이지 보기
        </Link>
      )}
    </div>
  );
}
