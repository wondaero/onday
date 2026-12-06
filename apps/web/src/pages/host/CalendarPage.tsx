import { useMemo, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Sheet } from '../../components/Sheet';
import {
  EVENT_TYPES,
  EVENT_TYPE_META,
  eventTypeLabel,
  formatWonShort,
  kstDateKey,
  type CalendarItem,
  type EventMode,
  type EventType,
  type LedgerEntry,
  type OndayEvent,
} from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';

/**
 * 달력: 한 화면에서 경조사 일정을 본다.
 *  - 내 경조사: 내가 등록한 행사 (events)
 *  - 갈 곳: 받은 알림에서 저장했거나 직접 적어 둔 경조사 (calendar_items)
 *  - 장부: 과거에 주고받은 날 (ledger_entries.event_date)
 * 날짜는 모두 한국 시간 기준.
 */
type Kind = 'mine' | 'going' | 'ledger';
interface CalEntry {
  id: string;
  date: string; // YYYY-MM-DD (KST)
  kind: Kind;
  title: string;
  sub: string;
  mode: EventMode;
  to?: string; // 누르면 이동할 앱 내부 경로
  deletable?: boolean;
}

const KIND_LABEL: Record<Kind, string> = { mine: '내 경조사', going: '갈 곳', ledger: '장부' };
const KIND_COLOR: Record<Kind, string> = {
  mine: 'var(--brand-forest-700)',
  going: 'var(--brand-terracotta-600)',
  ledger: 'var(--gray-400)',
};
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const VIEW_KEY = 'onday.calendarView';
const SORT_KEY = 'onday.feedSort';

const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' });

function toEntries(events: OndayEvent[], items: CalendarItem[], ledger: LedgerEntry[]): CalEntry[] {
  return [
    ...events.map<CalEntry>((e) => ({
      id: `e:${e.id}`,
      date: kstDateKey(e.starts_at),
      kind: 'mine',
      title: e.title,
      sub: `${eventTypeLabel(e.type, e.custom_type)} · ${timeFmt.format(new Date(e.starts_at))}`,
      mode: e.mode,
      to: `/host/events/${e.id}`,
    })),
    ...items.map<CalEntry>((c) => ({
      id: `c:${c.id}`,
      date: kstDateKey(c.starts_at),
      kind: 'going',
      title: c.counterpart_name ? `${c.counterpart_name}님 ${c.event_type ? EVENT_TYPE_META[c.event_type].label : '경조사'}` : c.title,
      sub: [c.all_day ? null : timeFmt.format(new Date(c.starts_at)), c.venue_name, c.memo].filter(Boolean).join(' · '),
      mode: c.mode,
      to: c.event_slug ? `/e/${c.event_slug}` : undefined,
      deletable: true,
    })),
    ...ledger
      .filter((l) => l.event_date)
      .map<CalEntry>((l) => ({
        id: `l:${l.id}`,
        date: l.event_date!,
        kind: 'ledger',
        title: `${l.counterpart_name}${l.event_type ? ` ${EVENT_TYPE_META[l.event_type].label}` : ''}`,
        sub: `${l.amount != null ? formatWonShort(l.amount) : (l.gift_note ?? '')} ${l.direction === 'given' ? '줌' : '받음'}`,
        mode: l.event_type === 'funeral' ? 'condolence' : 'celebration',
      })),
  ];
}

/** Supabase 미연결(미리보기)용 예시 일정: 이번 달 기준 */
function demoEntries(): CalEntry[] {
  const now = new Date();
  const ym = kstDateKey(now).slice(0, 8);
  const d = (n: number) => `${ym}${String(n).padStart(2, '0')}`;
  // 이번 달 기준 m달 뒤(음수면 앞) n일. 그달에 없는 날은 말일로
  const m = (months: number, n: number) => {
    const base = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + months, 1));
    const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
    return `${base.toISOString().slice(0, 8)}${String(Math.min(n, last)).padStart(2, '0')}`;
  };
  const G = (id: string, date: string, title: string, sub: string, mode: EventMode = 'celebration', to?: string): CalEntry => ({ id, date, kind: 'going', title, sub, mode, to, deletable: true });
  return [
    // 이번 달
    G('d1', d(6), '박지훈님 결혼식', '오후 12:30 · 예시웨딩홀', 'celebration', '/e/demo'),
    G('d2', d(13), '이영희님 장례식', '예시병원 장례식장', 'condolence', '/e/demo-funeral'),
    { id: 'd3', date: d(20), kind: 'mine', title: '김민수 ♥ 이지은 결혼식', sub: '결혼식 · 오후 12:30', mode: 'celebration', to: '/host/events/demo' },
    G('d5', d(20), '회사 동기 개업', '오후 6:00 · 강남역 3번 출구'),
    G('d6', d(20), '사촌 돌잔치', '오후 1:00 · 예시뷔페'),
    G('d7', d(27), '대학 동기 결혼식', '오전 11:00 · 예시컨벤션'),
    { id: 'd4', date: d(3), kind: 'ledger', title: '최수진 돌잔치', sub: '5만 원 줌', mode: 'celebration' },
    // 다음 달 이후
    G('n1', m(1, 3), '팀장님 자녀 결혼식', '오후 2:00 · 예시호텔'),
    G('n2', m(1, 10), '고모부 칠순', '오후 6:00 · 예시한정식'),
    G('n3', m(1, 24), '친구 집들이', '저녁 7:00'),
    G('n4', m(2, 7), '박서연님 결혼식', '오후 12:00 · 예시웨딩홀'),
    G('n5', m(2, 7), '거래처 대표 부친상', '예시대학병원 장례식장', 'condolence'),
    G('n6', m(3, 15), '조카 돌잔치', '오전 11:30'),
    G('n7', m(4, 2), '고등학교 친구 결혼식', '오후 3:30 · 예시성당'),
    // 지난 일정
    G('p1', d(1) < kstDateKey(now) ? d(1) : m(-1, 28), '김태호님 결혼식', '오후 1:00 · 예시웨딩홀'),
    G('p2', m(-1, 15), '최민준님 모친상', '예시병원 장례식장', 'condolence'),
    G('p3', m(-1, 9), '회사 선배 결혼식', '오전 11:00 · 예시컨벤션'),
    G('p4', m(-2, 22), '옆집 개업', '오후 5:00'),
    G('p5', m(-3, 5), '외할머니 팔순', '오후 12:00 · 예시한정식'),
    { id: 'p6', date: m(-2, 12), kind: 'mine', title: '아버지 환갑 잔치', sub: '칠순·팔순 · 오후 12:00', mode: 'celebration' },
    { id: 'l2', date: m(-1, 20), kind: 'ledger', title: '이정민 결혼식', sub: '10만 원 줌', mode: 'celebration' },
  ];
}

export function CalendarPage() {
  const todayKey = kstDateKey(new Date());
  const [month, setMonth] = useState(() => todayKey.slice(0, 7)); // "YYYY-MM"
  const [selected, setSelected] = useState(todayKey);
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [slide, setSlide] = useState<'prev' | 'next' | null>(null);
  // 보기 방식: 달력 / 목록. 마지막 선택을 기억한다
  const [view, setViewState] = useState<'month' | 'list'>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'month'));
  const setView = (v: 'month' | 'list') => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const navigate = useNavigate();

  const { data: entries, reload } = useQuery(async () => {
    if (!supabase) return demoEntries();
    const [ev, items, ledger] = await Promise.all([
      supabase.from('events').select('*'),
      supabase.from('calendar_items').select('*'),
      supabase.from('ledger_entries').select('*').not('event_date', 'is', null),
    ]);
    return toEntries((ev.data ?? []) as OndayEvent[], (items.data ?? []) as CalendarItem[], (ledger.data ?? []) as LedgerEntry[]);
  }, []);

  const byDate = useMemo(() => {
    const m = new Map<string, CalEntry[]>();
    for (const e of entries ?? []) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [entries]);

  const [y, mo] = month.split('-').map(Number) as [number, number];
  const firstDow = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells: Array<string | null> = [
    ...Array<null>(firstDow).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];

  function shift(delta: number) {
    const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    setSlide(delta > 0 ? 'next' : 'prev');
  }

  // 좌우로 밀어 달 넘기기: 가로 이동이 50px 이상이고 세로보다 클 때만 (세로 스크롤과 헷갈리지 않게)
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    const t = e.changedTouches[0];
    touch.current = null;
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1);
  };

  // 고른 날이 비었을 때 보여 줄 다음 일정 (고른 날 이후, 장부 제외)
  const next = (entries ?? [])
    .filter((e) => e.kind !== 'ledger' && e.date > selected)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const dayList = byDate.get(selected) ?? [];

  async function remove(e: CalEntry) {
    if (!supabase || !confirm(`'${e.title}' 일정을 지울까요?`)) return;
    await requireSupabase().from('calendar_items').delete().eq('id', e.id.slice(2));
    void reload();
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1 className="sr-only">달력</h1>
        <div className="seg" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}>
            달력
          </button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
            목록
          </button>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setChoosing(true)}>
          + 일정 추가
        </button>
      </div>
      {view === 'list' ? (
        <>
          {adding && (
            <AddForm
              date={selected}
              onDone={() => {
                setAdding(false);
                void reload();
              }}
            />
          )}
          <FeedView
            entries={entries ?? []}
            today={todayKey}
            onDelete={supabase ? remove : undefined}
            onPick={(d) => {
              setMonth(d.slice(0, 7));
              setSelected(d);
              setView('month');
            }}
          />
        </>
      ) : (
        <>
        <section className="card" style={{ padding: 'var(--space-3)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
            <button className="btn btn-ghost" onClick={() => shift(-1)} aria-label="이전 달">
              ‹
            </button>
            <b style={{ fontSize: 'var(--text-lg)' }}>
              {y}년 {mo}월
            </b>
            <button className="btn btn-ghost" onClick={() => shift(1)} aria-label="다음 달">
              ›
            </button>
          </div>
          <div
            key={month}
            className={`cal-grid${slide ? ` cal-slide-${slide}` : ''}`}
            role="grid"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {WEEK.map((w, i) => (
              <div key={w} className="cal-dow" style={{ color: i === 0 ? 'var(--danger)' : undefined }}>
                {w}
              </div>
            ))}
            {cells.map((key, i) =>
              key ? (
                <button
                  key={key}
                  className="cal-cell"
                  aria-pressed={key === selected}
                  aria-label={`${Number(key.slice(8))}일${byDate.get(key)?.length ? `, 일정 ${byDate.get(key)!.length}개` : ''}`}
                  data-today={key === todayKey || undefined}
                  onClick={() => setSelected(key)}
                >
                  <span style={{ color: i % 7 === 0 ? 'var(--danger)' : undefined }}>{Number(key.slice(8))}</span>
                  <span className="cal-dots">
                    {(byDate.get(key) ?? []).slice(0, 3).map((e) => (
                      <i key={e.id} style={{ background: KIND_COLOR[e.kind] }} />
                    ))}
                  </span>
                </button>
              ) : (
                <div key={`b${i}`} />
              ),
            )}
          </div>
          <div className="row small muted" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-4)' }}>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <span key={k}>
                <i className="cal-legend" style={{ background: KIND_COLOR[k] }} /> {KIND_LABEL[k]}
              </span>
            ))}
          </div>
        </section>

        <section id="day-section">
          <h2>
            {Number(selected.slice(5, 7))}월 {Number(selected.slice(8))}일
          </h2>
          {dayList.length === 0 ? (
            <>
              <p className="muted">일정이 없어요.</p>
              {next && (
                <button
                  type="button"
                  className="next-entry"
                  onClick={() => {
                    setMonth(next.date.slice(0, 7));
                    setSelected(next.date);
                  }}
                >
                  <span className="small muted">다음 일정</span>
                  <span>
                    <b>
                      {Number(next.date.slice(5, 7))}/{Number(next.date.slice(8))}
                    </b>{' '}
                    {next.title}
                  </span>
                  <span className="row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              )}
            </>
          ) : (
            <ul className="list">
              {dayList.map((e) => (
                <EntryRow key={e.id} e={e} onDelete={e.deletable && supabase ? () => remove(e) : undefined} />
              ))}
            </ul>
          )}
          {adding ? (
            <AddForm
              date={selected}
              onDone={() => {
                setAdding(false);
                void reload();
              }}
            />
          ) : (
            <button className="btn btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={() => setChoosing(true)}>
              + 이 날 일정 추가
            </button>
          )}
        </section>
        </>
      )}
      {choosing && (
        <AddChooser
          date={selected}
          onClose={() => setChoosing(false)}
          onOthers={() => {
            setChoosing(false);
            setAdding(true);
            window.setTimeout(() => document.getElementById('add-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
          }}
          onMine={() => navigate(`/host/events/new?date=${selected}`, { replace: true })}
        />
      )}
    </main>
  );
}

/**
 * 목록 보기: 맨 위 '지난 일정'(접힘) → '다가오는 일정'(펼침). 둘 다 접었다 펼 수 있다.
 * 정렬 버튼: 묶음마다 따로. 날짜 오름차순(기본) / 내림차순.
 * 장부(지난 기록)는 장부 탭에 있으므로 뺀다.
 */
function FeedView({ entries, today, onDelete, onPick }: { entries: CalEntry[]; today: string; onDelete?: (e: CalEntry) => void; onPick: (date: string) => void }) {
  const own = entries.filter((e) => e.kind !== 'ledger');
  const upcoming = own.filter((e) => e.date >= today);
  const past = own.filter((e) => e.date < today);
  return (
    <section className="feed">
      {past.length > 0 && (
        <FeedSection id="feed-past" title="지난 일정" list={past} storageKey={`${SORT_KEY}.past`} today={today} onDelete={onDelete} onPick={onPick} />
      )}
      <FeedSection
        id="feed-upcoming"
        title="다가오는 일정"
        list={upcoming}
        storageKey={`${SORT_KEY}.upcoming`}
        defaultOpen
        empty="다가오는 일정이 없어요."
        today={today}
        onDelete={onDelete}
        onPick={onPick}
      />
    </section>
  );
}

/**
 * 접었다 펴는 묶음. 머리줄: [› 제목⁽개수⁾ ······ (날짜순 ↑)]  (펼치면 ⌄)
 * 정렬은 묶음마다 따로(기본 오름차순, 선택 기억). 펼쳤을 때만 정렬 버튼이 보인다.
 */
function FeedSection({
  id,
  title,
  list,
  storageKey,
  defaultOpen = false,
  empty,
  ...rest
}: {
  id: string;
  title: string;
  list: CalEntry[];
  storageKey: string;
  defaultOpen?: boolean;
  empty?: string;
  today: string;
  onDelete?: (e: CalEntry) => void;
  onPick: (date: string) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [asc, setAsc] = useState(() => localStorage.getItem(storageKey) !== 'desc');
  const toggleSort = () => {
    localStorage.setItem(storageKey, asc ? 'desc' : 'asc');
    setAsc(!asc);
  };
  const sorted = [...list].sort((a, b) => (asc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  return (
    <div className="accordion" data-open={open || undefined}>
      <div className="accordion-head">
        <button type="button" className="accordion-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <svg className="accordion-chevron" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="accordion-title">
            {title}
            <span className="count-badge" aria-label={`${list.length}건`}>
              {list.length}
            </span>
          </span>
        </button>
        {open && list.length > 1 && (
          <button type="button" className="sort-btn" onClick={toggleSort} aria-label={`${title} 날짜 ${asc ? '오름차순. 누르면 내림차순' : '내림차순. 누르면 오름차순'}`}>
            <span className="sort-pill">
              날짜순 <span aria-hidden="true">{asc ? '↑' : '↓'}</span>
            </span>
          </button>
        )}
      </div>
      {open && (
        <div className="accordion-body" id={id}>
          {list.length === 0 ? <p className="muted">{empty}</p> : <FeedGroups list={sorted} {...rest} />}
        </div>
      )}
    </div>
  );
}

function FeedGroups({ list, today, onDelete, onPick }: { list: CalEntry[]; today: string; onDelete?: (e: CalEntry) => void; onPick: (date: string) => void }) {
  const byMonth = new Map<string, Map<string, CalEntry[]>>();
  for (const e of list) {
    const m = byMonth.get(e.date.slice(0, 7)) ?? new Map<string, CalEntry[]>();
    m.set(e.date, [...(m.get(e.date) ?? []), e]);
    byMonth.set(e.date.slice(0, 7), m);
  }
  const dday = (d: string) => {
    const n = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
    return n === 0 ? '오늘' : n > 0 ? `D-${n}` : `${-n}일 전`;
  };
  return (
    <>
      {[...byMonth].map(([ym, days]) => (
        <div key={ym} className="feed-month">
          <h2>
            {Number(ym.slice(0, 4))}년 {Number(ym.slice(5))}월
          </h2>
          {[...days].map(([d, items]) => (
            <div key={d} className="feed-day">
              <button type="button" className="feed-date" onClick={() => onPick(d)} aria-label={`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 달력에서 보기`}>
                <b>{Number(d.slice(8))}</b>
                <span>{WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}요일</span>
              </button>
              <div className="feed-items">
                <span className="small muted">{dday(d)}</span>
                <ul className="list">
                  {items.map((e) => (
                    <EntryRow key={e.id} e={e} onDelete={e.deletable && onDelete ? () => onDelete(e) : undefined} />
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** 일정 추가: 지인 경조사(달력에 적기) / 내 경조사(하객용 QR 만들기) */
function AddChooser({ date, onClose, onOthers, onMine }: { date: string; onClose: () => void; onOthers: () => void; onMine: () => void }) {
  return (
    <Sheet title={`${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일에 무엇을 적을까요?`} onClose={onClose}>
      <button type="button" className="choice" onClick={onOthers}>
        <b>지인 경조사</b>
        <span className="small muted">갈 곳·부고 받은 곳을 달력에 적어 둬요</span>
      </button>
      <button type="button" className="choice" onClick={onMine}>
        <b>내 경조사</b>
        <span className="small muted">내가(우리 집이) 치르는 결혼식·돌잔치·장례. 하객용 QR과 계좌 안내를 만들어요</span>
      </button>
    </Sheet>
  );
}

function EntryRow({ e, showDate, onDelete }: { e: CalEntry; showDate?: boolean; onDelete?: () => void }) {
  const body = (
    <>
      <span className="badge" style={{ color: e.mode === 'condolence' ? 'var(--gray-700)' : KIND_COLOR[e.kind], flex: 'none' }}>
        {KIND_LABEL[e.kind]}
      </span>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700 }}>{e.title}</div>
        <div className="small muted">
          {showDate && `${Number(e.date.slice(5, 7))}/${Number(e.date.slice(8))} · `}
          {e.sub}
        </div>
      </div>
    </>
  );
  return (
    <li>
      {e.to ? (
        <Link to={e.to} style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flex: 1, color: 'inherit', textDecoration: 'none' }}>
          {body}
        </Link>
      ) : (
        body
      )}
      {onDelete && (
        <button className="btn btn-ghost small" onClick={onDelete}>
          삭제
        </button>
      )}
    </li>
  );
}

/** 온데이 알림 없이 들은 경조사를 직접 적어 두기 */
function AddForm({ date, onDone }: { date: string; onDone: () => void }) {
  const { session } = useAuth();
  const [who, setWho] = useState('');
  const [type, setType] = useState<EventType>('wedding');
  const [time, setTime] = useState('');
  const [venue, setVenue] = useState('');
  const [memo, setMemo] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!who.trim()) return setError('누구의 경조사인지 적어 주세요.');
    if (!supabase) {
      alert(`예시 화면이라 저장되지 않아요.\n실제로는 달력에 "${who.trim()}님 ${EVENT_TYPE_META[type].label}"으로 남습니다.`);
      return onDone();
    }
    const { error } = await requireSupabase()
      .from('calendar_items')
      .insert({
        owner_id: session!.user.id,
        title: `${who.trim()}님 ${EVENT_TYPE_META[type].label}`,
        counterpart_name: who.trim(),
        event_type: type,
        mode: EVENT_TYPE_META[type].defaultMode,
        starts_at: new Date(`${date}T${time || '00:00'}:00+09:00`).toISOString(),
        all_day: !time,
        venue_name: venue.trim() || null,
        memo: memo.trim() || null,
      });
    if (error) return setError('저장하지 못했습니다.');
    onDone();
  }

  return (
    <form className="card" id="add-form" onSubmit={save} style={{ marginTop: 'var(--space-4)' }}>
      <label className="field">
        <span>누구의 경조사</span>
        <input className="input" value={who} onChange={(e) => setWho(e.target.value)} placeholder="예: 박지훈" />
      </label>
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          <span>종류</span>
          <select className="input" value={type} onChange={(e) => setType(e.target.value as EventType)}>
            {EVENT_TYPES.filter((t) => t !== 'other').map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>시간 (선택)</span>
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>장소 (선택)</span>
        <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} />
      </label>
      <label className="field">
        <span>메모 (선택)</span>
        <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="row">
        <button className="btn btn-primary" style={{ flex: 1 }}>
          저장
        </button>
        <button type="button" className="btn" onClick={onDone}>
          닫기
        </button>
      </div>
    </form>
  );
}
