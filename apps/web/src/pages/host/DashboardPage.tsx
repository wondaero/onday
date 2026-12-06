import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { EVENT_TYPE_META, formatWon, kstDateKey, type CalendarItem, type LedgerEntry, type OndayEvent } from '@onday/shared';
import { Sheet } from '../../components/Sheet';
import { DEMO_LEDGER } from '../../lib/demo';
import { supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { demoEntries, EntryRow, giftLine, toEntries, type CalEntry, type LedgerLite } from './CalendarPage';

type Filter = 'all' | 'mine' | 'going' | 'nodate' | 'check';
type Rec = LedgerLite & Pick<LedgerEntry, 'needs_check' | 'event_id'>;
const REC_COLS = 'id, counterpart_name, direction, amount, gift_note, event_type, event_date, method, method_note, needs_check, event_id';
/** 경조사 탭의 한 줄. 날짜 없는 기록은 date '' */
type Row = CalEntry & { check?: boolean };

/**
 * 장부 기록을 경조사 줄로:
 *  - 낸 기록(내가 하객) = 그 사람의 경조사 한 줄 (일정과 이어진 것은 일정 줄에 이미 합쳐져 있어 뺀다)
 *  - 받은 기록은 내 경조사 안에 있다. 행사가 정해지지 않은 옛 기록만 '행사 미지정' 한 줄로 모은다
 */
function recordRows(recs: Rec[], linked: Set<string>): { rows: Row[]; loose: Rec[] } {
  const rows = recs
    .filter((l) => l.direction === 'given' && !linked.has(l.id))
    .map<Row>((l) => ({
      id: `l:${l.id}`,
      date: l.event_date ?? '',
      kind: 'going',
      title: `${l.counterpart_name}님 ${l.event_type ? EVENT_TYPE_META[l.event_type].label : '경조사'}`,
      sub: giftLine(l).trim() || '금액 모름',
      mode: l.event_type === 'funeral' ? 'condolence' : 'celebration',
      to: `/host/records/${l.id}`,
      check: l.needs_check,
    }));
  return { rows, loose: recs.filter((l) => l.direction === 'received' && !l.event_id) };
}
const FILTER_KEY = 'onday.eventsView'; // 기본을 '내 경조사'로 바꾸며 키를 새로 (예전 '전체' 저장값을 따르지 않게)
const FILTERS: Array<[Filter, string]> = [
  ['mine', '내 경조사'],
  ['going', '지인 경조사'],
  ['all', '전체'],
  ['nodate', '날짜 미정'],
  ['check', '확인 필요'],
];

/**
 * 경조사 탭: 내 경조사(내가 치르는 행사) + 지인 경조사(갈 곳)를 한곳에. 필터로 나눠 본다.
 * 달력 탭은 날짜로 보는 곳, 여기는 행사 단위로 모아 보는 곳. 장부 기록은 넣지 않는다.
 * 낸 기록(엑셀로 올린 옛 기록 포함)도 지인 경조사 한 줄씩. 날짜 미정·확인 필요로 거를 수 있다.
 * 불러오기: 행사·일정·장부 3건 병렬. 장부는 필요한 열만 (1천 건에 약 100KB 추정)
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [filter, setFilterState] = useState<Filter>(() => {
    const v = params.get('view') ?? localStorage.getItem(FILTER_KEY); // ?view=going 처럼 바로 열기
    return v === 'all' || v === 'going' || v === 'nodate' || v === 'check' ? v : 'mine'; // 기본: 내 경조사 (지인 경조사는 달력에서도 보인다)
  });
  const setFilter = (f: Filter) => {
    localStorage.setItem(FILTER_KEY, f);
    setFilterState(f);
  };
  const [choosing, setChoosing] = useState(false);

  const [looseOpen, setLooseOpen] = useState(false);

  const { data, loading } = useQuery(async (): Promise<{ rows: Row[]; loose: Rec[] }> => {
    if (!supabase) {
      const demo = DEMO_LEDGER as Rec[];
      return { rows: [...demoEntries().filter((e) => e.kind !== 'ledger'), ...recordRows(demo, new Set()).rows], loose: [] };
    }
    const [ev, items, recs] = await Promise.all([
      supabase.from('events').select('*'),
      supabase.from('calendar_items').select('*'),
      supabase.from('ledger_entries').select(REC_COLS),
    ]);
    if (ev.error) throw ev.error;
    if (items.error) throw items.error;
    if (recs.error) throw recs.error;
    const list = (items.data ?? []) as CalendarItem[];
    const ledger = (recs.data ?? []) as Rec[];
    const linked = new Set(list.map((c) => c.ledger_entry_id).filter((x): x is string => !!x));
    const base = toEntries((ev.data ?? []) as OndayEvent[], list, ledger).filter((e) => e.kind !== 'ledger');
    const r = recordRows(ledger, linked);
    return { rows: [...base, ...r.rows], loose: r.loose };
  }, []);
  const entries = data?.rows;
  const loose = data?.loose ?? [];

  const today = kstDateKey(new Date());
  const { upcoming, past, undated, counts } = useMemo(() => {
    const all = entries ?? [];
    const match = (e: Row, f: Filter) => (f === 'all' ? true : f === 'nodate' ? !e.date : f === 'check' ? !!e.check : e.kind === f);
    const shown = all.filter((e) => match(e, filter));
    return {
      // 다가오는 일정은 가까운 순, 지난 일정은 최근 순, 날짜 미정은 맨 아래
      upcoming: shown.filter((e) => e.date && e.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
      past: shown.filter((e) => e.date && e.date < today).sort((a, b) => b.date.localeCompare(a.date)),
      undated: shown.filter((e) => !e.date),
      counts: Object.fromEntries(FILTERS.map(([f]) => [f, all.filter((e) => match(e, f)).length])) as Record<Filter, number>,
    };
  }, [entries, filter, today]);

  const add = () => {
    if (filter === 'mine') return navigate('/host/events/new');
    setChoosing(true);
  };
  const empty = upcoming.length + past.length + undated.length === 0 && !(filter === 'mine' && loose.length);
  const label = (e: Row) => (e.kind === 'mine' ? '내 경조사' : '지인 경조사');

  return (
    <main className="page">
      <div className="page-head">
        <h1>경조사</h1>
        <button type="button" className="btn btn-primary" onClick={add}>
          + 등록
        </button>
      </div>
      <select className="input events-filter" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="경조사 거르기">
        {FILTERS.map(([f, label]) => (
          <option key={f} value={f}>
            {label}
            {entries ? ` (${counts[f]})` : ''}
          </option>
        ))}
      </select>

      {loading && <p className="muted">불러오는 중…</p>}
      {entries && empty && (
        <div className="card">
          {filter === 'nodate' || filter === 'check' ? (
            <p>{filter === 'nodate' ? '날짜 미정인 기록이 없어요.' : '확인할 기록이 없어요.'}</p>
          ) : filter === 'going' ? (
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
              <EntryRow key={e.id} e={e} showDate label={label(e)} />
            ))}
          </ul>
        </>
      )}
      {past.length > 0 && (
        <>
          <h2 className="events-sub">지난 경조사</h2>
          <ul className="list">
            {past.map((e) => (
              <EntryRow key={e.id} e={e} showDate label={label(e)} />
            ))}
          </ul>
        </>
      )}
      {undated.length > 0 && (
        <>
          <h2 className="events-sub">날짜 미정</h2>
          <ul className="list">
            {undated.map((e) => (
              <EntryRow key={e.id} e={e} label={label(e)} />
            ))}
          </ul>
        </>
      )}
      {(filter === 'mine' || filter === 'all') && loose.length > 0 && (
        <button type="button" className="btn btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={() => setLooseOpen(true)}>
          행사가 정해지지 않은 받은 기록 {loose.length}건
        </button>
      )}
      {looseOpen && (
        <Sheet title="행사 미지정 받은 기록" onClose={() => setLooseOpen(false)}>
          <p className="small muted" style={{ marginTop: 0 }}>
            예전에 행사 없이 남긴 받은 기록이에요. 지난 행사를 '내 경조사'로 등록하고 그 안에서 다시 적으면 행사별로 모여요.
          </p>
          <ul className="list">
            {loose.map((l) => (
              <li key={l.id}>
                <Link className="row-main" to={`/host/records/${l.id}`} replace>
                  <b>{l.counterpart_name}</b>
                  <span className="small">{l.amount != null ? formatWon(l.amount) : (l.gift_note ?? '금액 모름')}{l.event_date && ` · ${l.event_date}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {choosing && (
        <Sheet title="무엇을 등록할까요?" onClose={() => setChoosing(false)}>
          <button type="button" className="choice" onClick={() => navigate('/host/events/new', { replace: true })}>
            <b>내 경조사</b>
            <span className="small muted">내가(우리 집이) 치르는 행사. 지난 행사는 기록용으로 만들고 하객 명단을 넣어요</span>
          </button>
          <button type="button" className="choice" onClick={() => navigate(`/host/calendar/new?date=${today}`, { replace: true })}>
            <b>지인 경조사 (갈 곳)</b>
            <span className="small muted">갈 곳·부고 받은 곳을 달력에 적어 두고, 낸 마음도 같이 남겨요</span>
          </button>
          <button type="button" className="choice" onClick={() => navigate('/host/records/new', { replace: true })}>
            <b>지난 기록 (낸 돈)</b>
            <span className="small muted">예전에 낸 축의금·조의금. 날짜·금액을 몰라도 기억나는 만큼 적어요</span>
          </button>
        </Sheet>
      )}
    </main>
  );
}
