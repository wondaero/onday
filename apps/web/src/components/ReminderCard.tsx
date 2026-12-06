import { useState } from 'react';
import { Link } from 'react-router';
import { REMINDER_OFFSETS, effectiveOffsets, kstDateKey, offsetLabel, type ReminderOverride, type ReminderTarget } from '@onday/shared';
import { useQuery } from '../lib/useQuery';
import { loadTargetReminder, saveOverride } from '../lib/reminders';
import { Sheet } from './Sheet';

export const offsetSummary = (list: number[]) =>
  list.length ? [...REMINDER_OFFSETS].filter((o) => list.includes(o)).map(offsetLabel).join(' · ') : '끔';

export function OffsetChips({ value, onChange, label }: { value: number[]; onChange: (v: number[]) => void; label: string }) {
  const toggle = (o: number) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o].sort((a, b) => b - a));
  return (
    <div className="chips" role="group" aria-label={label}>
      {REMINDER_OFFSETS.map((o) => (
        <button key={o} type="button" className="chip" aria-pressed={value.includes(o)} onClick={() => toggle(o)}>
          {offsetLabel(o)}
        </button>
      ))}
    </div>
  );
}

/**
 * 이 행사 알림: 기본값을 따르거나, 이 행사만 따로 정한다.
 *  - 내 경조사·지인 경조사 상세의 '알림 설정' 바텀시트에서 쓴다 (알림 설정 화면에는 기본값만 둔다).
 *  - 불러오기: 기본값 1행 + 이 행사 따로 설정 1행.
 *  - bare: 카드 테두리 없이 (떠오르는 창 안에서)
 */
type Target = Pick<ReminderTarget, 'kind' | 'id' | 'title' | 'date'>;

/** 상세 화면 오른쪽 위 '알림 설정' → 이 행사 알림을 바텀시트에서 고른다 (내 경조사·지인 경조사 공용) */
export function ReminderButton({ target }: { target: Target }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        알림 설정
      </button>
      {open && (
        <Sheet title="개별 알림" onClose={() => setOpen(false)}>
          <ReminderCard target={target} bare />
        </Sheet>
      )}
    </>
  );
}

export function ReminderCard({ target, bare }: { target: Target; bare?: boolean }) {
  const { data, setData } = useQuery(() => loadTargetReminder(target), [target.kind, target.id]);
  const [open, setOpen] = useState(!!bare); // 바텀시트에서는 바로 고르게
  const [msg, setMsg] = useState<string | null>(null);

  if (!data) return <p className="small muted">알림 설정 불러오는 중…</p>;
  const ov = data.override;
  const eff = effectiveOffsets(data.prefs, ov ?? undefined);
  const upcoming = target.date >= kstDateKey(new Date());

  async function set(o: ReminderOverride | null) {
    setData((d) => (d ? { ...d, override: o } : d));
    const ok = await saveOverride(target, o);
    setMsg(ok ? '저장했어요' : '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    window.setTimeout(() => setMsg(null), 1800);
  }

  const body = (
    <>
      {!bare && <h2 style={{ marginTop: 0 }}>이 행사 알림</h2>}
      {bare && (
        <p className="notice small" style={{ marginTop: 0 }}>
          <b>{target.title}</b>에만 적용되는 개별 알림이에요. 다른 행사는 그대로 기본값을 따라요.
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {ov ? '개별 알림 · ' : '기본값 따름 · '}
        {upcoming && `일정 ${offsetSummary(eff.dday)} / `}매년 {offsetSummary(eff.annual)}
      </p>
      {open ? (
        <div className={bare ? 'reminder-picks' : 'review-panel'}>
          {upcoming && (
            <>
              <p className="small" style={{ margin: '0 0 var(--space-2)' }}>
                <b>일정 알림</b>
              </p>
              <OffsetChips value={eff.dday} label={`${target.title} 일정 알림`} onChange={(v) => void set({ dday: v, annual: ov?.annual ?? null })} />
            </>
          )}
          <p className="small" style={{ margin: 'var(--space-3) 0 var(--space-2)' }}>
            <b>매년 알림</b>
          </p>
          <OffsetChips value={eff.annual} label={`${target.title} 매년 알림`} onChange={(v) => void set({ dday: ov?.dday ?? null, annual: v })} />
          <div className="review-actions">
            {ov && (
              <button type="button" className="btn btn-ghost" onClick={() => void set(null)}>
                기본값으로 되돌리기
              </button>
            )}
            {!bare && (
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                접기
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="review-actions">
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            개별 알림 정하기
          </button>
        </div>
      )}
      <p className="small muted" style={{ margin: 'var(--space-3) 0 0' }}>
        모든 행사 기본값은 <Link to="/host/notifications/settings">알림 설정</Link>에서 바꿔요.
      </p>
      {msg && (
        <p className="toast" role="status">
          {msg}
        </p>
      )}
    </>
  );
  return bare ? <div>{body}</div> : <section className="card">{body}</section>;
}
