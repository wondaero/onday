import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { describeWhen, eventTypeLabel, formatWon, kstDateKey, type CalendarItem, type LedgerEntry, type OndayEvent } from '@onday/shared';
import { Sheet } from '../../components/Sheet';
import { DEMO_LEDGER } from '../../lib/demo';
import { LOCAL } from '../../lib/mode';
import { localDb } from '../../lib/local';
import { supabase } from '../../lib/supabase';
import { fetchAllPages, fetchGivenAndLoose } from '../../lib/ledgerAll';
import { useQuery } from '../../lib/useQuery';
import { fetchCategories } from '../../lib/categories';
import { AddChooser, demoEntries, EntryRow, exactDate, giftLine, toEntries, type CalEntry, type LedgerLite } from './CalendarPage';

/** cat:<id> = 내 카테고리 하나만 (지인 경조사 '기타') */
type Filter = 'all' | 'mine' | 'going' | 'nodate' | 'check' | `cat:${string}`;
type Rec = LedgerLite & Pick<LedgerEntry, 'needs_check' | 'event_id' | 'category_id'>;
const REC_COLS = 'id, counterpart_name, direction, amount, gift_note, event_type, custom_type, category_id, event_date, date_precision, method, method_note, needs_check, event_id';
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
      // 그해쯤·그달쯤은 '날짜 미정'으로 (달력·연대기에도 안 나온다). 대략 날짜는 요약에
      date: exactDate(l) ? l.event_date! : '',
      kind: 'going',
      title: `${l.counterpart_name}님 ${l.event_type ? eventTypeLabel(l.event_type, l.custom_type) : '경조사'}`,
      sub: [exactDate(l) ? null : describeWhen(l) || null, giftLine(l).trim() || '금액 모름'].filter(Boolean).join(' · '),
      mode: l.event_type === 'funeral' ? 'condolence' : 'celebration',
      to: `/host/records/${l.id}`,
      check: l.needs_check,
      categoryId: l.category_id ?? null,
    }));
  return { rows, loose: recs.filter((l) => l.direction === 'received' && !l.event_id) };
}
// 고른 필터는 이번에 쓰는 동안만 기억 (sessionStorage). 새로 열면 기본 규칙: 내 경조사가 있으면 내 경조사, 없고 지인 경조사만 있으면 지인 경조사
const FILTER_KEY = 'onday.eventsView';
const isFilter = (v: string | null): v is Filter =>
  v === 'mine' || v === 'going' || v === 'all' || v === 'nodate' || v === 'check' || (!!v && v.startsWith('cat:') && v.length > 4);
const FILTERS: Array<[Filter, string]> = [
  ['all', '전체'],
  ['mine', '내 경조사'],
  ['going', '지인 경조사'],
  ['nodate', '날짜 모름·대략'],
  ['check', '확인 필요'],
];

const matchFilter = (e: Row, f: Filter) =>
  f.startsWith('cat:') ? e.categoryId === f.slice(4) : f === 'all' ? true : f === 'nodate' ? !e.date : f === 'check' ? !!e.check : e.kind === f;

/**
 * 경조사 탭: 내 경조사(내가 치르는 행사) + 지인 경조사(남의 일, 지난 것·앞으로 것 모두)를 한곳에. 필터로 나눠 본다.
 * 홈 탭(달력·목록·연대기)은 날짜로 보는 곳, 여기는 행사 단위로 모아 보는 곳. 장부 기록은 넣지 않는다.
 * 낸 기록(엑셀로 올린 옛 기록 포함)도 지인 경조사 한 줄씩. 날짜 미정·확인 필요로 거를 수 있다.
 * 불러오기: 행사·일정·장부 3갈래 병렬, 각각 1000건씩 끝까지. 장부는 낸 기록·행사 없는 받은 기록만, 필요한 열만
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // 직접 고른 필터 (?view=going 처럼 주소로 바로 열기 포함). 없으면 아래 기본 규칙
  const [chosen, setChosen] = useState<Filter | null>(() => {
    const v = params.get('view') ?? sessionStorage.getItem(FILTER_KEY);
    return isFilter(v) ? v : null;
  });
  const setFilter = (f: Filter) => {
    sessionStorage.setItem(FILTER_KEY, f);
    setChosen(f);
  };
  const [choosing, setChoosing] = useState(false);

  const [looseOpen, setLooseOpen] = useState(false);

  const { data, loading } = useQuery(async (): Promise<{ rows: Row[]; loose: Rec[] }> => {
    if (!supabase && LOCAL) {
      // 로그인 없이 이용: 기기 저장소 (서버와 같은 계산)
      const ledger = localDb.ledger.filter((l) => l.direction === 'given' || !l.event_id) as Rec[];
      const linked = new Set(localDb.items.map((c) => c.ledger_entry_id).filter((x): x is string => !!x));
      const r = recordRows(ledger, linked);
      return { rows: [...toEntries([], localDb.items, ledger).filter((e) => e.kind !== 'ledger'), ...r.rows], loose: r.loose };
    }
    if (!supabase) {
      const demo = DEMO_LEDGER as Rec[];
      return { rows: [...demoEntries().filter((e) => e.kind !== 'ledger'), ...recordRows(demo, new Set()).rows], loose: [] };
    }
    // 1000건 넘어도 빠지지 않게 이어 받는다. 장부는 낸 기록·행사 없는 옛 받은 기록만 (내 경조사의 받은 기록은 행사 한 줄 안에)
    const sb = supabase;
    const [events, list, ledger] = await Promise.all([
      fetchAllPages<OndayEvent>((f, t) => sb.from('events').select('*').order('starts_at').order('id').range(f, t)),
      fetchAllPages<CalendarItem>((f, t) => sb.from('calendar_items').select('*').order('starts_at').order('id').range(f, t)),
      fetchGivenAndLoose<Rec>(REC_COLS),
    ]);
    const linked = new Set(list.map((c) => c.ledger_entry_id).filter((x): x is string => !!x));
    const base = toEntries(events, list, ledger).filter((e) => e.kind !== 'ledger');
    const r = recordRows(ledger, linked);
    return { rows: [...base, ...r.rows], loose: r.loose };
  }, []);
  const entries = data?.rows;
  const loose = data?.loose ?? [];
  // 내 카테고리 (거르기 목록에 '카테고리: 생일'처럼). 요청 1건
  const { data: cats } = useQuery(fetchCategories, []);
  const catCount = (id: string) => (entries ?? []).filter((e) => e.categoryId === id).length;

  const today = kstDateKey(new Date());
  const counts = useMemo(() => {
    const all = entries ?? [];
    return Object.fromEntries(FILTERS.map(([f]) => [f, all.filter((e) => matchFilter(e, f)).length])) as Record<Filter, number>;
  }, [entries]);
  // 지운 카테고리를 고른 채로 남아 있으면 기본으로
  const stale = !!chosen?.startsWith('cat:') && !!cats && !cats.some((c) => `cat:${c.id}` === chosen);
  const filter: Filter = (!stale && chosen) || (counts.mine === 0 && counts.going > 0 ? 'going' : 'mine');
  const { upcoming, past, undated } = useMemo(() => {
    const shown = (entries ?? []).filter((e) => matchFilter(e, filter));
    return {
      // 다가오는 일정은 가까운 순, 지난 일정은 최근 순, 날짜 모름·대략은 맨 아래
      upcoming: shown.filter((e) => e.date && e.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
      past: shown.filter((e) => e.date && e.date < today).sort((a, b) => b.date.localeCompare(a.date)),
      undated: shown.filter((e) => !e.date),
    };
  }, [entries, filter, today]);

  // 필터와 상관없이 늘 같은 고르기 (달력의 일정 등록과 같은 창)
  const add = () => setChoosing(true);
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
        {!!cats?.length && (
          <optgroup label="내 카테고리">
            {cats.map((c) => (
              <option key={c.id} value={`cat:${c.id}`}>
                {c.name}
                {entries ? ` (${catCount(c.id)})` : ''}
              </option>
            ))}
          </optgroup>
        )}
      </select>

      {loading && <p className="muted">불러오는 중…</p>}
      {entries && empty && (
        <div className="card">
          {filter.startsWith('cat:') ? (
            <p>이 카테고리로 적은 지인 경조사가 없어요.</p>
          ) : filter === 'nodate' || filter === 'check' ? (
            <p>{filter === 'nodate' ? '날짜를 모르거나 대략인 기록이 없어요.' : '확인할 기록이 없어요.'}</p>
          ) : filter === 'going' ? (
            <p>아직 적어 둔 지인 경조사가 없어요. 다녀온 곳·다녀올 곳을 적어 두면 달력에도 나와요.</p>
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
          <h2 className="events-sub">날짜 모름·대략</h2>
          <ul className="list">
            {undated.map((e) => (
              <EntryRow key={e.id} e={e} label={label(e)} />
            ))}
          </ul>
        </>
      )}
      {(filter === 'mine' || filter === 'all') && loose.length > 0 && (
        <button type="button" className="btn btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={() => setLooseOpen(true)}>
          행사가 정해지지 않은 받은 마음 {loose.length}건
        </button>
      )}
      {looseOpen && (
        <Sheet title="행사 미지정 받은 마음" onClose={() => setLooseOpen(false)}>
          <p className="small muted" style={{ marginTop: 0 }}>
            예전에 행사 없이 남긴 받은 마음이에요. 지난 행사를 '내 경조사'로 등록하고 그 안에서 다시 적으면 행사별로 모여요.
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
        <AddChooser
          date={today}
          title="무엇을 등록할까요?"
          onClose={() => setChoosing(false)}
          onOthers={() => navigate(`/host/calendar/new?date=${today}`, { replace: true })}
          onMine={() => navigate('/host/events/new', { replace: true })}
          onImport={() => navigate('/host/import', { replace: true })}
        />
      )}
    </main>
  );
}
