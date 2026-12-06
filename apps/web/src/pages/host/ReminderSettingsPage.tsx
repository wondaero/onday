import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  REMINDER_OFFSETS,
  effectiveOffsets,
  kstDateKey,
  offsetLabel,
  reminderTypeLabel,
  targetKey,
  type ReminderOverride,
  type ReminderPrefs,
  type ReminderTarget,
} from '@onday/shared';
import { useQuery } from '../../lib/useQuery';
import { loadReminderData, saveOverride, savePrefs } from '../../lib/reminders';

const summary = (list: number[]) =>
  list.length ? [...REMINDER_OFFSETS].filter((o) => list.includes(o)).map(offsetLabel).join(' · ') : '끔';

/**
 * 알림 설정
 *  - 모든 행사 기본값: 일정 알림(D-day) / 매년 알림. 여러 개 고를 수 있다.
 *  - 행사별로 따로: 기본값 대신 이 행사만 다르게. 아무것도 안 고르면 이 행사는 끔.
 */
export function ReminderSettingsPage() {
  const { data, setData } = useQuery(loadReminderData, []);
  const [params] = useSearchParams();
  const focus = params.get('target');
  const [open, setOpen] = useState<string | null>(focus);
  const [saved, setSaved] = useState<string | null>(null);
  const today = kstDateKey(new Date());

  useEffect(() => {
    if (focus && data) document.getElementById(`rt-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus, data]);

  if (!data) return <p className="page muted">불러오는 중…</p>;

  const flash = (ok: boolean) => {
    setSaved(ok ? '저장했어요' : '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    window.setTimeout(() => setSaved(null), 1800);
  };

  async function setPrefs(p: ReminderPrefs) {
    setData((d) => (d ? { ...d, prefs: p } : d));
    flash(await savePrefs(p));
  }
  async function setOverride(t: ReminderTarget, o: ReminderOverride | null) {
    setData((d) => {
      if (!d) return d;
      const overrides = { ...d.overrides };
      if (o) overrides[targetKey(t)] = o;
      else delete overrides[targetKey(t)];
      return { ...d, overrides };
    });
    flash(await saveOverride(t, o));
  }

  // 다가오는 행사 먼저, 그다음 지난 행사(최근 것부터)
  const targets = [...data.targets].sort((a, b) => {
    const fa = a.date >= today, fb = b.date >= today;
    if (fa !== fb) return fa ? -1 : 1;
    return fa ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
  });

  return (
    <main className="page">
      <p className="small">
        <Link to="/host/notifications">‹ 알림</Link>
      </p>
      <h1>알림 설정</h1>

      <section className="card">
        <h2>일정 알림</h2>
        <p className="small muted">행사 날짜 전에 알려 드려요. 여러 개 고를 수 있고, 모든 행사에 적용돼요.</p>
        <OffsetChips value={data.prefs.dday} onChange={(v) => void setPrefs({ ...data.prefs, dday: v })} label="일정 알림" />
      </section>

      <section className="card">
        <h2>매년 알림</h2>
        <p className="small muted">기일·결혼기념일처럼 해마다 같은 날 기준으로 알려 드려요. 예: '1주 전'은 매년 그날 1주 전.</p>
        <OffsetChips value={data.prefs.annual} onChange={(v) => void setPrefs({ ...data.prefs, annual: v })} label="매년 알림" />
        <p className="small muted" style={{ marginTop: 'var(--space-3)' }}>
          양력 날짜 기준이에요. 음력 기일은 아직 지원하지 않아요.
        </p>
      </section>

      <h2>행사별로 따로 정하기</h2>
      <p className="small muted">내 경조사와 달력에 적어 둔 일정이에요. 따로 정하지 않으면 위 기본값을 따라요.</p>
      <ul className="list">
        {targets.map((t) => {
          const key = targetKey(t);
          const ov = data.overrides[key];
          const eff = effectiveOffsets(data.prefs, ov);
          const upcoming = t.date >= today;
          const isOpen = open === key;
          return (
            <li key={key} id={`rt-${key}`} className="review-row" data-mode={t.mode}>
              <div className="review-head">
                <div className="row-title">
                  <b>{t.title}</b>
                  <span className="badge">{reminderTypeLabel(t)}</span>
                </div>
                <span className="small muted">{t.date.replace(/-/g, '.')}</span>
              </div>
              <span className="small muted">
                {ov ? '따로 · ' : '기본값 · '}
                {upcoming && `일정 ${summary(eff.dday)} / `}매년 {summary(eff.annual)}
              </span>
              {isOpen ? (
                <div className="review-panel">
                  {upcoming && (
                    <>
                      <p className="small" style={{ margin: '0 0 var(--space-2)' }}>
                        <b>일정 알림</b>
                      </p>
                      <OffsetChips
                        value={eff.dday}
                        label={`${t.title} 일정 알림`}
                        onChange={(v) => void setOverride(t, { dday: v, annual: ov?.annual ?? null })}
                      />
                    </>
                  )}
                  <p className="small" style={{ margin: 'var(--space-3) 0 var(--space-2)' }}>
                    <b>매년 알림</b>
                  </p>
                  <OffsetChips
                    value={eff.annual}
                    label={`${t.title} 매년 알림`}
                    onChange={(v) => void setOverride(t, { dday: ov?.dday ?? null, annual: v })}
                  />
                  <div className="review-actions">
                    {ov && (
                      <button type="button" className="btn btn-ghost" onClick={() => void setOverride(t, null)}>
                        기본값으로 되돌리기
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => setOpen(null)}>
                      닫기
                    </button>
                  </div>
                </div>
              ) : (
                <div className="review-actions">
                  <button type="button" className="btn" onClick={() => setOpen(key)}>
                    따로 정하기
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {targets.length === 0 && <p className="muted">아직 행사나 일정이 없어요. 달력에 지인 경조사를 적어 두면 여기에 나와요.</p>}

      {saved && (
        <p className="toast" role="status">
          {saved}
        </p>
      )}
    </main>
  );
}

function OffsetChips({ value, onChange, label }: { value: number[]; onChange: (v: number[]) => void; label: string }) {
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
