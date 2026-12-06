import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { kstDateKey, type CalendarItem, type OndayEvent } from '@onday/shared';
import { supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { AddChooser, demoEntries, EntryRow, LEDGER_COLS, toEntries, type CalEntry, type LedgerLite } from './CalendarPage';

type Filter = 'all' | 'mine' | 'going';
const FILTER_KEY = 'onday.eventsView'; // 기본을 '내 경조사'로 바꾸며 키를 새로 (예전 '전체' 저장값을 따르지 않게)
const FILTERS: Array<[Filter, string]> = [
  ['all', '전체'],
  ['mine', '내 경조사'],
  ['going', '지인 경조사'],
];

/**
 * 경조사 탭: 내 경조사(내가 치르는 행사) + 지인 경조사(갈 곳)를 한곳에. 필터로 나눠 본다.
 * 달력 탭은 날짜로 보는 곳, 여기는 행사 단위로 모아 보는 곳. 장부 기록은 넣지 않는다.
 * 불러오기: 행사·일정 2건 병렬 + 일정에 이어진 장부 기록만 1건(낸 금액 표시용, 이어진 것이 있을 때만)
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const [filter, setFilterState] = useState<Filter>(() => {
    const v = localStorage.getItem(FILTER_KEY);
    return v === 'all' || v === 'going' ? v : 'mine'; // 기본: 내 경조사 (지인 경조사는 달력에서도 보인다)
  });
  const setFilter = (f: Filter) => {
    localStorage.setItem(FILTER_KEY, f);
    setFilterState(f);
  };
  const [choosing, setChoosing] = useState(false);

  const { data: entries, loading } = useQuery(async (): Promise<CalEntry[]> => {
    if (!supabase) return demoEntries().filter((e) => e.kind !== 'ledger');
    const [ev, items] = await Promise.all([supabase.from('events').select('*'), supabase.from('calendar_items').select('*')]);
    if (ev.error) throw ev.error;
    if (items.error) throw items.error;
    const list = (items.data ?? []) as CalendarItem[];
    const linked = list.map((c) => c.ledger_entry_id).filter((x): x is string => !!x);
    const ledger = linked.length ? ((await supabase.from('ledger_entries').select(LEDGER_COLS).in('id', linked)).data ?? []) : [];
    return toEntries((ev.data ?? []) as OndayEvent[], list, ledger as LedgerLite[]).filter((e) => e.kind !== 'ledger');
  }, []);

  const today = kstDateKey(new Date());
  const { upcoming, past, counts } = useMemo(() => {
    const all = entries ?? [];
    const shown = all.filter((e) => filter === 'all' || e.kind === filter);
    return {
      // 다가오는 일정은 가까운 순, 지난 일정은 최근 순
      upcoming: shown.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
      past: shown.filter((e) => e.date < today).sort((a, b) => b.date.localeCompare(a.date)),
      counts: { all: all.length, mine: all.filter((e) => e.kind === 'mine').length, going: all.filter((e) => e.kind === 'going').length } as Record<Filter, number>,
    };
  }, [entries, filter, today]);

  const add = () => {
    if (filter === 'mine') return navigate('/host/events/new');
    if (filter === 'going') return navigate(`/host/calendar/new?date=${today}`);
    setChoosing(true);
  };
  const empty = upcoming.length + past.length === 0;

  return (
    <main className="page">
      <div className="page-head">
        <h1>경조사</h1>
        <button type="button" className="btn btn-primary" onClick={add}>
          + 등록
        </button>
      </div>
      <div className="seg events-filter" role="group" aria-label="경조사 거르기">
        {FILTERS.map(([f, label]) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} aria-label={entries ? `${label} ${counts[f]}건` : label}>
            {label}
          </button>
        ))}
      </div>

      {loading && <p className="muted">불러오는 중…</p>}
      {entries && empty && (
        <div className="card">
          {filter === 'going' ? (
            <p>아직 적어 둔 지인 경조사가 없어요. 갈 곳·부고 받은 곳을 적어 두면 달력에도 나와요.</p>
          ) : (
            <>
              <p>아직 등록한 경조사가 없어요.</p>
              <p className="small muted">결혼식·돌잔치처럼 내가 여는 행사를 등록하면 하객용 QR과 링크가 생기고, 하객이 남긴 기록이 모여요.</p>
            </>
          )}
        </div>
      )}
      {upcoming.length > 0 && (
        <>
          <h2 className="events-sub">다가오는 경조사</h2>
          <ul className="list">
            {upcoming.map((e) => (
              <EntryRow key={e.id} e={e} showDate label={e.kind === 'mine' ? '내 경조사' : '지인 경조사'} />
            ))}
          </ul>
        </>
      )}
      {past.length > 0 && (
        <>
          <h2 className="events-sub">지난 경조사</h2>
          <ul className="list">
            {past.map((e) => (
              <EntryRow key={e.id} e={e} showDate label={e.kind === 'mine' ? '내 경조사' : '지인 경조사'} />
            ))}
          </ul>
        </>
      )}

      {choosing && (
        <AddChooser
          date={today}
          title="무엇을 등록할까요?"
          onClose={() => setChoosing(false)}
          onOthers={() => navigate(`/host/calendar/new?date=${today}`, { replace: true })}
          onMine={() => navigate('/host/events/new', { replace: true })}
        />
      )}
    </main>
  );
}
