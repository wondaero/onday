import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { EVENT_TYPES, eventTypeLabel, formatWon, type EventType } from '@onday/shared';
import { useQuery } from '../../lib/useQuery';
import { fetchYearly, type YearlyRow } from '../../lib/stats';

type YearKey = 'all' | 'unknown' | number;

interface Sum {
  n: number;
  sum: number;
  unknown: number;
}
const empty = (): Sum => ({ n: 0, sum: 0, unknown: 0 });
const add = (s: Sum, r: YearlyRow) => {
  s.n += r.n;
  s.sum += r.amount_sum;
  s.unknown += r.unknown_n;
};

/**
 * 한 해 정리: 내 장부(보낸·받은 마음)를 해마다 합쳐 본다. 본인 것만 (서버 my_ledger_yearly).
 * 행사 전체 합계가 아니라 내가 적은 기록의 합이다. 받은 마음도 내 장부에 반영된 것만 들어간다.
 */
export function StatsPage() {
  const q = useQuery(fetchYearly, []);
  const rows = q.data;
  const years = useMemo(() => [...new Set((rows ?? []).map((r) => r.year).filter((y): y is number => y != null))].sort((a, b) => b - a), [rows]);
  const hasUnknown = !!rows?.some((r) => r.year == null);
  const thisYear = new Date().getFullYear();
  const [picked, setPicked] = useState<YearKey | null>(null);
  const year: YearKey = picked ?? (years.includes(thisYear) ? thisYear : (years[0] ?? 'all'));

  const view = useMemo(() => {
    const given = empty();
    const received = empty();
    // 기타는 내 카테고리(이름)별로 나눠 보인다: 'other|생일', 'other|집들이' …
    const byType = new Map<string, { type: EventType | null; custom: string | null; given: Sum; received: Sum }>();
    for (const r of rows ?? []) {
      if (year === 'unknown' ? r.year != null : year !== 'all' && r.year !== year) continue;
      add(r.direction === 'given' ? given : received, r);
      const key = `${r.event_type}|${r.custom_type ?? ''}`;
      const t = byType.get(key) ?? { type: r.event_type, custom: r.custom_type, given: empty(), received: empty() };
      add(r.direction === 'given' ? t.given : t.received, r);
      byType.set(key, t);
    }
    const order = (t: EventType | null) => (t == null ? EVENT_TYPES.length : EVENT_TYPES.indexOf(t));
    const types = [...byType.values()].sort(
      (a, b) => order(a.type) - order(b.type) || (a.custom == null ? 1 : b.custom == null ? -1 : a.custom.localeCompare(b.custom, 'ko')),
    );
    return { given, received, types };
  }, [rows, year]);

  const cell = (s: Sum) => (s.n ? `${s.sum ? formatWon(s.sum) : '-'} · ${s.n}번` : '-');
  const unknown = view.given.unknown + view.received.unknown;

  return (
    <main className="page">
      <h1>한 해 정리</h1>
      <p className="small muted" style={{ marginTop: 0 }}>
        내 장부에 적은 보낸·받은 마음을 해마다 모아 봐요. 나만 볼 수 있어요.
      </p>

      {q.error ? (
        <p className="small" role="alert">
          불러오지 못했어요. <button type="button" className="btn" onClick={() => void q.reload()}>다시 시도</button>
        </p>
      ) : !rows ? (
        <p className="small muted">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <p className="muted">
          아직 기록이 없어요. <Link to="/host/records/new">기록 적기</Link>
        </p>
      ) : (
        <>
          <div className="chips stats-years" role="group" aria-label="해 고르기">
            {years.map((y) => (
              <button key={y} type="button" className="chip" aria-pressed={year === y} onClick={() => setPicked(y)}>
                {y}년
              </button>
            ))}
            {hasUnknown && (
              <button type="button" className="chip" aria-pressed={year === 'unknown'} onClick={() => setPicked('unknown')}>
                날짜 모름
              </button>
            )}
            <button type="button" className="chip" aria-pressed={year === 'all'} onClick={() => setPicked('all')}>
              전체
            </button>
          </div>

          <div className="card">
            <div className="stat-pair">
              <div>
                <span className="small muted">보낸 마음 · {view.given.n}번</span>
                <strong>{view.given.sum ? formatWon(view.given.sum) : '-'}</strong>
              </div>
              <div>
                <span className="small muted">받은 마음 · {view.received.n}번</span>
                <strong>{view.received.sum ? formatWon(view.received.sum) : '-'}</strong>
              </div>
              {unknown > 0 && <p className="small muted">금액 모름·선물 {unknown}건은 합계에서 빠져 있어요.</p>}
            </div>
          </div>

          <h2>종류별</h2>
          <ul className="list stats-types">
            {view.types.map((t) => (
              <li key={`${t.type}|${t.custom ?? ''}`} data-mode={t.type === 'funeral' ? 'condolence' : undefined}>
                <b>{t.type ? eventTypeLabel(t.type, t.custom) : '종류 모름'}</b>
                <span className="small">보냄 {cell(t.given)}</span>
                <span className="small">받음 {cell(t.received)}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">받은 마음은 받은 내역에서 확인해 장부에 반영한 것만 들어가요.</p>
        </>
      )}
    </main>
  );
}
