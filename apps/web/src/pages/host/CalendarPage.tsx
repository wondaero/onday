import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Sheet } from '../../components/Sheet';
import {
  EVENT_TYPE_META,
  eventTypeLabel,
  formatWonShort,
  giveMethodLabel,
  kstDateKey,
  type CalendarItem,
  type EventMode,
  type LedgerEntry,
  type OndayEvent,
} from '@onday/shared';
import { LOCAL } from '../../lib/mode';
import { localDb } from '../../lib/local';
import { supabase } from '../../lib/supabase';
import { fetchAllPages, fetchGivenAndLoose } from '../../lib/ledgerAll';
import { useQuery } from '../../lib/useQuery';
import { DEMO_LEDGER } from '../../lib/demo';

/**
 * 달력: 한 화면에서 경조사 일정을 본다.
 *  - 내 경조사: 내가 등록한 행사 (events)
 *  - 지인 경조사: 받은 알림에서 저장했거나 직접 적어 둔 남의 경조사 (calendar_items). 다녀온 뒤 늦게 적어도 된다
 *  - 장부: 과거에 주고받은 날 (ledger_entries.event_date)
 * 날짜는 모두 한국 시간 기준.
 */
type Kind = 'mine' | 'going' | 'ledger';
export interface CalEntry {
  id: string;
  date: string; // YYYY-MM-DD (KST)
  kind: Kind;
  title: string;
  sub: string;
  mode: EventMode;
  to?: string; // 누르면 이동할 앱 내부 경로
  guestTo?: string; // 예시: 온데이 초대장 주소 (실제는 calendar_items.event_slug)
  categoryId?: string | null; // 지인 경조사 '기타'의 내 카테고리 (경조사 탭 거르기)
}

const KIND_LABEL: Record<Kind, string> = { mine: '내 경조사', going: '지인 경조사', ledger: '기록' };
const KIND_COLOR: Record<Kind, string> = {
  mine: 'var(--brand-forest-700)',
  going: 'var(--brand-terracotta-600)',
  ledger: 'var(--gray-400)',
};
/** 점 색: 장례는 누구 일이든 어두운 회색, 일정 없이 적은 기록은 옅은 회색, 그 밖엔 내 경조사 초록 · 지인 경조사 주황 (달력·연대기 공통) */
const FUNERAL_COLOR = 'var(--gray-600)';
const dotColor = (e: Pick<CalEntry, 'kind' | 'mode'>) => (e.mode === 'condolence' ? FUNERAL_COLOR : KIND_COLOR[e.kind]);
const LEGEND: { label: string; color: string }[] = [
  { label: '내 경조사', color: KIND_COLOR.mine },
  { label: '지인 경조사', color: KIND_COLOR.going },
  { label: '장례', color: FUNERAL_COLOR },
  { label: '일정 없는 기록', color: KIND_COLOR.ledger },
];
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const VIEW_KEY = 'onday.calendarView';
type View = 'month' | 'list' | 'timeline';
const SORT_KEY = 'onday.feedSort';

const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' });

/** 장부 기록 한 줄 요약: '10만 원 냄 · 이체' */
export const giftLine = (l: LedgerLite) =>
  `${l.amount != null ? formatWonShort(l.amount) : (l.gift_note ?? '')} ${l.direction === 'given' ? '보냄' : '받음'}${giveMethodLabel(l) ? ` · ${giveMethodLabel(l)}` : ''}`;

/** 달력에 필요한 장부 열만 (장부는 한 행사에 수백 줄이 될 수 있다) */
export type LedgerLite = Pick<LedgerEntry, 'id' | 'counterpart_name' | 'direction' | 'amount' | 'gift_note' | 'event_type' | 'custom_type' | 'event_date' | 'date_precision' | 'method' | 'method_note'>;
export const LEDGER_COLS = 'id, counterpart_name, direction, amount, gift_note, event_type, custom_type, event_date, date_precision, method, method_note';
/** 정확한 날짜가 있는 기록만 달력·연대기에 (날짜 모름·그해쯤·그달쯤은 1일에 찍으면 그날 일처럼 보여서 뺀다) */
export const exactDate = (l: Pick<LedgerLite, 'event_date' | 'date_precision'>) => !!l.event_date && (l.date_precision ?? 'day') === 'day';

/**
 * 지인 경조사 일정 제목. 마음 기록과 이어져 있으면 기록의 이름을 쓴다
 * (기록 고치기에서 이름을 바꿔도 일정 쪽 이름은 그대로라 둘이 달라 보이던 문제. 이름은 기록이 기준)
 */
export function itemTitle(c: Pick<CalendarItem, 'counterpart_name' | 'event_type' | 'title'>, linked?: Pick<LedgerLite, 'counterpart_name'> | null): string {
  const name = linked?.counterpart_name || c.counterpart_name;
  // '기타'는 직접 입력한 이름(예: 승진)이 title에 들어 있다
  return name && c.event_type !== 'other' ? `${name}님 ${c.event_type ? EVENT_TYPE_META[c.event_type].label : '경조사'}` : c.title;
}

export function toEntries(events: OndayEvent[], items: CalendarItem[], ledger: LedgerLite[]): CalEntry[] {
  // 일정과 이어진 장부 기록은 일정 한 줄에 합친다 (같은 날 두 줄로 나오지 않게)
  const byId = new Map(ledger.map((l) => [l.id, l]));
  const linked = new Set(items.map((c) => c.ledger_entry_id).filter((x): x is string => !!x));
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
      title: itemTitle(c, c.ledger_entry_id ? byId.get(c.ledger_entry_id) : null),
      sub: [
        c.ledger_entry_id && byId.get(c.ledger_entry_id) ? giftLine(byId.get(c.ledger_entry_id)!) : null,
        c.all_day ? null : timeFmt.format(new Date(c.starts_at)),
        c.venue_name,
        c.memo, // 목록에서는 한 줄로 잘린다 (전체는 상세에서)
      ]
        .filter(Boolean)
        .join(' · '),
      mode: c.mode,
      to: `/host/calendar/${c.id}`, // 지인 경조사 상세 (온데이 초대장은 그 안에서)
      categoryId: c.category_id ?? null,
    })),
    ...ledger
      .filter((l) => exactDate(l) && !linked.has(l.id))
      .map<CalEntry>((l) => ({
        id: `l:${l.id}`,
        date: l.event_date!,
        kind: 'ledger',
        title: `${l.counterpart_name}${l.event_type ? ` ${eventTypeLabel(l.event_type, l.custom_type)}` : ''}`,
        sub: giftLine(l),
        mode: l.event_type === 'funeral' ? 'condolence' : 'celebration',
        to: `/host/records/${l.id}`,
      })),
  ];
}

/** 예시: 달력 예시 일정을 지인 경조사 상세·마음 적기에서 쓰는 모양으로 */
export function demoCalendarItem(id: string): CalendarItem | null {
  if (LOCAL) return localDb.items.find((x) => x.id === id) ?? null;
  const e = demoEntries().find((x) => x.id === id && x.kind === 'going');
  if (!e) return null;
  return {
    id, owner_id: 'demo-owner', title: e.title, event_type: null, mode: e.mode, starts_at: `${e.date}T03:00:00Z`, all_day: true,
    venue_name: null, counterpart_name: null, memo: e.sub || null, notification_id: null, event_slug: e.guestTo?.replace('/e/', '') ?? null,
    ledger_entry_id: null, followup_dismissed: false, contact_id: null, created_at: '',
  };
}

/** Supabase 미연결(미리보기)용 예시 일정: 이번 달 기준 */
export function demoEntries(): CalEntry[] {
  if (LOCAL) return toEntries([], localDb.items, localDb.ledger.filter((l) => l.direction === 'given' || !l.event_id));
  const now = new Date();
  const ym = kstDateKey(now).slice(0, 8);
  const d = (n: number) => `${ym}${String(n).padStart(2, '0')}`;
  // 이번 달 기준 m달 뒤(음수면 앞) n일. 그달에 없는 날은 말일로
  const m = (months: number, n: number) => {
    const base = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + months, 1));
    const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
    return `${base.toISOString().slice(0, 8)}${String(Math.min(n, last)).padStart(2, '0')}`;
  };
  const G = (id: string, date: string, title: string, sub: string, mode: EventMode = 'celebration', to?: string): CalEntry => ({ id, date, kind: 'going', title, sub, mode, to: `/host/calendar/${id}`, guestTo: to });
  return [
    // 이번 달
    G('d1', d(6), '박지훈님 결혼식', '오후 12:30 · 예시웨딩홀', 'celebration', '/e/demo'),
    G('d2', d(13), '이영희님 장례식', '예시병원 장례식장', 'condolence', '/e/demo-funeral'),
    { id: 'd3', date: d(20), kind: 'mine', title: '김민수 ♥ 이지은 결혼식', sub: '결혼식 · 오후 12:30', mode: 'celebration', to: '/host/events/demo' },
    G('d5', d(20), '회사 동기 개업', '오후 6:00 · 강남역 3번 출구'),
    G('d6', d(20), '사촌 돌잔치', '오후 1:00 · 예시뷔페'),
    G('d7', d(27), '대학 동기 결혼식', '오전 11:00 · 예시컨벤션'),
    { id: 'd4', date: d(3), kind: 'ledger', title: '최수진 돌잔치', sub: '5만 원 보냄', mode: 'celebration' },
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
    { id: 'l2', date: m(-1, 20), kind: 'ledger', title: '이정민 결혼식', sub: '10만 원 보냄', mode: 'celebration' },
  ];
}

export function CalendarPage() {
  const todayKey = kstDateKey(new Date());
  const [month, setMonth] = useState(() => todayKey.slice(0, 7)); // "YYYY-MM"
  const [selected, setSelected] = useState(todayKey);
  const [choosing, setChoosing] = useState(false);
  const [slide, setSlide] = useState<'prev' | 'next' | null>(null);
  // 보기 방식: 달력 / 목록 / 연대기. 마지막 선택을 기억한다
  const [view, setViewState] = useState<View>(() => {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'list' || v === 'timeline' ? v : 'month';
  });
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const navigate = useNavigate();

  const { data } = useQuery(async (): Promise<{ entries: CalEntry[]; inexact: number }> => {
    if (!supabase) {
      const linked = new Set(LOCAL ? localDb.items.map((c) => c.ledger_entry_id).filter(Boolean) : []);
      return { entries: demoEntries(), inexact: DEMO_LEDGER.filter((l) => l.direction === 'given' && !linked.has(l.id) && !exactDate(l)).length };
    }
    // 1000건 넘어도 빠지지 않게 이어 받는다. 장부는 낸 기록·행사 없는 옛 받은 기록만 (내 경조사의 받은 기록은 행사 한 줄 안에)
    const sb = supabase;
    const [ev, items, ledger] = await Promise.all([
      fetchAllPages<OndayEvent>((f, t) => sb.from('events').select('*').order('starts_at').order('id').range(f, t)),
      fetchAllPages<CalendarItem>((f, t) => sb.from('calendar_items').select('*').order('starts_at').order('id').range(f, t)),
      fetchGivenAndLoose<LedgerLite>(LEDGER_COLS),
    ]);
    // 날짜가 정확하지 않은 낸 기록 수 (경조사 탭 '날짜 미정'에 나오는 것과 같은 기준)
    const linked = new Set(items.map((c) => c.ledger_entry_id).filter((x): x is string => !!x));
    const inexact = ledger.filter((l) => l.direction === 'given' && !linked.has(l.id) && !exactDate(l)).length;
    return { entries: toEntries(ev, items, ledger), inexact };
  }, []);
  const entries = data?.entries;
  const inexactLink =
    data && data.inexact > 0 ? (
      <p className="inexact-link">
        <Link to="/host/events?view=nodate">날짜가 정확하지 않은 기록 {data.inexact}건 보기 ›</Link>
      </p>
    ) : null;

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

  return (
    <main className="page">
      <div className="page-head">
        <h1 className="sr-only">홈</h1>
        <div className="seg" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}>
            달력
          </button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
            목록
          </button>
          <button type="button" aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}>
            연대기
          </button>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setChoosing(true)}>
          + 일정 추가
        </button>
      </div>
      {view === 'timeline' ? (
        <TimelineView entries={entries ?? []} today={todayKey} footer={inexactLink} />
      ) : view === 'list' ? (
        <>
          <FeedView
            entries={entries ?? []}
            today={todayKey}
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
                      <i key={e.id} style={{ background: dotColor(e) }} />
                    ))}
                  </span>
                </button>
              ) : (
                <div key={`b${i}`} />
              ),
            )}
          </div>
          <div className="row small muted" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-4)' }}>
            {LEGEND.map((l) => (
              <span key={l.label}>
                <i className="cal-legend" style={{ background: l.color }} /> {l.label}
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
                <EntryRow key={e.id} e={e} />
              ))}
            </ul>
          )}
          <button className="btn btn-block" style={{ marginTop: 'var(--space-4)' }} onClick={() => setChoosing(true)}>
            + 이 날 일정 추가
          </button>
        </section>
        {inexactLink}
        </>
      )}
      {choosing && (
        <AddChooser
          date={selected}
          onClose={() => setChoosing(false)}
          onOthers={() => navigate(`/host/calendar/new?date=${selected}`, { replace: true })}
          onMine={() => navigate(`/host/events/new?date=${selected}`, { replace: true })}
        />
      )}
    </main>
  );
}

/**
 * 목록 보기: 맨 위 '지난 일정'(접힘) → '다가오는 일정'(펼침). 둘 다 접었다 펼 수 있다.
 * 정렬 버튼: 묶음마다 따로. 날짜 오름차순(기본) / 내림차순.
 * 장부 기록(지난 기록)은 경조사 탭에 있으므로 뺀다.
 */
function FeedView({ entries, today, onPick }: { entries: CalEntry[]; today: string; onPick: (date: string) => void }) {
  const own = entries.filter((e) => e.kind !== 'ledger');
  const upcoming = own.filter((e) => e.date >= today);
  const past = own.filter((e) => e.date < today);
  return (
    <section className="feed">
      {past.length > 0 && (
        <FeedSection id="feed-past" title="지난 일정" list={past} storageKey={`${SORT_KEY}.past`} today={today} onPick={onPick} />
      )}
      <FeedSection
        id="feed-upcoming"
        title="다가오는 일정"
        list={upcoming}
        storageKey={`${SORT_KEY}.upcoming`}
        defaultOpen
        empty="다가오는 일정이 없어요."
        today={today}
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

function FeedGroups({ list, today, onPick }: { list: CalEntry[]; today: string; onPick: (date: string) => void }) {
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
                <ul className="list">
                  {items.map((e, i) => (
                    <EntryRow key={e.id} e={e} aside={i === 0 ? dday(d) : undefined} />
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

/**
 * 연대기: 가운데 세로줄 하나에 모든 경조사를 시간순(위가 오래된 것)으로, 왼쪽·오른쪽 번갈아.
 * 카드에는 경조사 이름만, 날짜는 카드 맞은편 줄 옆에. 종류는 점 색으로(달력과 같은 색).
 * 해마다 표시, 오늘 위치로 처음 스크롤. 오늘 위는 실선, 아래는 점선(아직 오지 않은 일).
 * 오늘 일정이 있으면 '오늘'과 오늘 일정을 상자 하나로 묶는다. 달력·목록과 같은 데이터를 쓴다 (요청 추가 없음).
 */
function TimelineView({ entries, today, footer }: { entries: CalEntry[]; today: string; footer?: ReactNode }) {
  const todayRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => [...entries].sort((a, b) => a.date.localeCompare(b.date)), [entries]);
  // 일정이 적어도 세로줄은 아래 탭 바로 위까지 (화면 높이 - 줄 시작 위치 - 페이지 아래 여백)
  useEffect(() => {
    const fit = () => {
      const el = lineRef.current;
      if (!el) return;
      const page = el.closest('.page');
      const bottomPad = page ? parseFloat(getComputedStyle(page).paddingBottom) : 0;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const after = el.nextElementSibling as HTMLElement | null; // 아래 '날짜가 정확하지 않은 기록' 링크 자리
      const afterH = after ? after.offsetHeight + parseFloat(getComputedStyle(after).marginTop) : 0;
      el.style.minHeight = `${Math.max(0, window.innerHeight - top - bottomPad - afterH)}px`;
      // '오늘' 아래로는 점선 (아직 오지 않은 일). 오늘 상자가 있으면 상자 아래부터
      const t = todayRef.current;
      if (t) el.style.setProperty('--tl-today', `${t.offsetTop + (t.classList.contains('tl-todaybox') ? t.offsetHeight : t.offsetHeight / 2)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [sorted.length]);
  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: 'center' });
  }, [sorted.length]);
  if (sorted.length === 0)
    return (
      <>
        <p className="muted" style={{ marginTop: 'var(--space-4)' }}>
          아직 일정이 없어요.
        </p>
        {footer}
      </>
    );

  const item = (e: CalEntry, i: number) => {
    const label = `${Number(e.date.slice(5, 7))}.${Number(e.date.slice(8))}`;
    const title = <b className="tl-title">{e.title}</b>;
    return (
      <div key={e.id} className="tl-item" data-side={i % 2 ? 'right' : 'left'} data-mode={e.mode === 'condolence' ? 'condolence' : undefined}>
        <i
          className="tl-dot"
          data-when={e.date < today ? 'past' : e.date === today ? 'today' : 'future'}
          style={{ '--dot': dotColor(e) } as CSSProperties}
          aria-hidden="true"
        />
        {e.to ? (
          <Link className="tl-card" to={e.to} aria-label={`${e.date === today ? '오늘' : label} ${KIND_LABEL[e.kind]} ${e.title}`}>
            {title}
          </Link>
        ) : (
          <div className="tl-card">{title}</div>
        )}
        {/* 오늘 상자 안에서는 날짜를 빼고 자리만 둔다 */}
        <span className="tl-date small muted" aria-hidden="true">
          {e.date === today ? '' : label}
        </span>
      </div>
    );
  };

  const rows: ReactNode[] = [];
  let year = '';
  const yearMark = (d: string) => {
    if (d.slice(0, 4) === year) return;
    year = d.slice(0, 4);
    rows.push(
      <div key={`y${year}`} className="tl-year">
        <span>{year}년</span>
      </div>,
    );
  };
  // 오늘 일정이 있으면 '오늘'과 함께 상자 하나로 묶는다. 없으면 '오늘' 표시만
  const todays = sorted.filter((e) => e.date === today);
  const todayMark =
    todays.length > 0 ? (
      <div key="today" className="tl-todaybox" ref={todayRef}>
        <div className="tl-today">
          <span>오늘</span>
        </div>
        {todays.map((e, j) => item(e, j))}
      </div>
    ) : (
      <div key="today" className="tl-today" ref={todayRef}>
        <span>오늘</span>
      </div>
    );
  let todayShown = false;
  let n = 0; // 번갈아 놓기 순번 (오늘 상자 뒤에도 이어진다)
  for (const e of sorted) {
    if (!todayShown && e.date >= today) {
      yearMark(today);
      rows.push(todayMark);
      todayShown = true;
      n += todays.length;
    }
    if (e.date === today) continue;
    yearMark(e.date);
    rows.push(item(e, n++));
  }
  if (!todayShown) {
    yearMark(today);
    rows.push(todayMark);
  }

  return (
    <section className="tl-wrap" aria-label="연대기">
      <div className="tl" ref={lineRef}>
        {rows}
      </div>
      {footer}
    </section>
  );
}

/** 일정 추가: 지인 경조사(달력에 적기) / 내 경조사(하객용 QR 만들기) */
export function AddChooser({
  date,
  title,
  onClose,
  onOthers,
  onMine,
  onImport,
}: {
  date: string;
  title?: string;
  onClose: () => void;
  onOthers: () => void;
  onMine: () => void;
  /** 있으면 '엑셀로 한꺼번에'도 보인다 (경조사 탭. 달력은 날짜별이라 없음) */
  onImport?: () => void;
}) {
  return (
    <Sheet title={title ?? `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일에 무엇을 적을까요?`} onClose={onClose}>
      <button type="button" className="choice" onClick={onOthers}>
        <b>지인 경조사</b>
        <span className="small muted">다녀온·다녀올 남의 경조사. 보낸 마음도 같이 남겨요</span>
      </button>
      <button type="button" className="choice" onClick={onMine}>
        <b>내 경조사</b>
        <span className="small muted">내가(우리 집이) 치르는 행사. 하객용 QR·계좌 안내를 만들고, 지난 행사는 하객 명단으로 기록해요</span>
      </button>
      {onImport && (
        <button type="button" className="btn btn-block" onClick={onImport}>
          엑셀로 한꺼번에 올리기
        </button>
      )}
    </Sheet>
  );
}

/**
 * 일정 한 줄: [배지 ........ D-3]
 *              제목
 *              요약 한 줄(넘치면 …)
 */
export function EntryRow({ e, showDate, label, aside }: { e: CalEntry; showDate?: boolean; label?: string; /** 배지 줄 오른쪽 (예: 5일 전) */ aside?: string }) {
  const body = (
    <div className="entry-body">
      <div className="entry-head">
        <span className="badge" style={{ color: e.mode === 'condolence' ? 'var(--gray-700)' : KIND_COLOR[e.kind] }}>
          {label ?? KIND_LABEL[e.kind]}
        </span>
        {aside && <span className="small muted">{aside}</span>}
      </div>
      <b className="entry-title">{e.title}</b>
      {(showDate || e.sub) && (
        <div className="small muted entry-sub">
          {showDate && `${Number(e.date.slice(5, 7))}/${Number(e.date.slice(8))} · `}
          {e.sub}
        </div>
      )}
    </div>
  );
  return (
    <li>
      {e.to ? (
        <Link to={e.to} className="entry-link">
          {body}
        </Link>
      ) : (
        body
      )}
    </li>
  );
}

/** 온데이 알림 없이 들은 경조사를 직접 적어 두기 */
