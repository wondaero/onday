import { formatWonShort, isOlderThanYears, normalizePhone, type Contact, type HistoryLine, type LedgerEntry } from '@onday/shared';

/** 장부를 거래 상대 단위로 묶은 것 (명단 선택 화면용) */
export interface Counterpart {
  key: string;
  /** 지인 목록의 id. 예시 화면·지인을 지운 기록은 null */
  contactId: string | null;
  name: string;
  phone: string | null;
  profileId: string | null;
  group: string | null;
  lastGiven: LedgerEntry | null; // 내가 준 가장 최근 기록
  lastReceived: LedgerEntry | null; // 내가 받은 가장 최근 기록
  lastDate: string | null;
  stale: boolean; // 마지막 교류 5년 초과
  /** 알림 보낼 사람 고르기에서 빼기 (지인 목록에서 정함) */
  excluded: boolean;
  entries: LedgerEntry[];
}

/**
 * 같은 사람 판정: 지인 목록(contact_id)이 정한 묶음이 우선. 서버 ledger_set_contact가 모든 기록에 지인을 붙인다
 * (가입자 > 번호·이름이 같으면 같은 사람 / 번호만 같고 이름이 다르면 따로 두고 '같은 번호 확인' / 번호가 다르면 다른 사람).
 * 아래 가입자·번호 묶음은 지인이 없는 기록(지인을 지운 기록 등)에만 쓰인다.
 * 번호 없는 기록은 이름·관계가 같아도 묶지 않는다 (같은 분이면 사용자가 고르거나 합친다).
 */
function keyOf(e: LedgerEntry): string {
  if (e.contact_id) return `c:${e.contact_id}`; // 지인 목록이 정한 묶음이 우선 (합치기·이름 고치기 반영)
  if (e.counterpart_profile_id) return `p:${e.counterpart_profile_id}`;
  if (e.counterpart_phone) return `t:${normalizePhone(e.counterpart_phone)}`;
  return `e:${e.id}`;
}

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at;
const newer = (a: LedgerEntry | null, b: LedgerEntry) => (!a || dateOf(b) > dateOf(a) ? b : a);

const blank = (key: string, name: string, contactId: string | null): Counterpart => ({
  key, contactId, name, phone: null, profileId: null, group: null, lastGiven: null, lastReceived: null, lastDate: null, stale: false, excluded: false, entries: [],
});

/**
 * contacts를 주면 지인 목록의 이름·관계·알림 제외를 쓰고, 기록이 없는 지인도 넣는다.
 * 안 주면(예시 화면 등) 기록만으로 묶는다.
 */
export function groupCounterparts(entries: LedgerEntry[], opts: { now?: Date; contacts?: Contact[] } = {}): Counterpart[] {
  const now = opts.now ?? new Date();
  const map = new Map<string, Counterpart>();
  for (const e of entries) {
    const k = keyOf(e);
    const c = map.get(k) ?? blank(k, e.counterpart_name, e.contact_id);
    c.entries.push(e);
    c.phone ??= e.counterpart_phone;
    c.profileId ??= e.counterpart_profile_id;
    c.group ??= e.group_label;
    if (e.direction === 'given') c.lastGiven = newer(c.lastGiven, e);
    else c.lastReceived = newer(c.lastReceived, e);
    if (!c.lastDate || dateOf(e) > c.lastDate) c.lastDate = dateOf(e);
    map.set(k, c);
  }
  for (const ct of opts.contacts ?? []) {
    const k = `c:${ct.id}`;
    const c = map.get(k) ?? blank(k, ct.name, ct.id);
    c.name = ct.name;
    c.group = ct.group_label;
    c.excluded = ct.notify_excluded;
    map.set(k, c);
  }
  const list = [...map.values()];
  for (const c of list) c.stale = c.lastDate ? isOlderThanYears(c.lastDate, 5, now) : false;

  // 정렬: 내가 돈을 준 사람 먼저(품앗이 1순위), 그다음 받기만 한 사람. 각각 최근 순.
  return list.sort((a, b) => {
    if (!!a.lastGiven !== !!b.lastGiven) return a.lastGiven ? -1 : 1;
    const da = a.lastGiven ? dateOf(a.lastGiven) : (a.lastDate ?? '');
    const db = b.lastGiven ? dateOf(b.lastGiven) : (b.lastDate ?? '');
    return db.localeCompare(da);
  });
}

/** 받는 사람 화면에 넣을 이력 스냅샷 (최근 3건) */
export function historySnapshot(c: Counterpart): HistoryLine[] {
  return [...c.entries]
    .sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
    .slice(0, 3)
    .map((e) => ({ direction: e.direction, amount: e.amount, gift_note: e.gift_note, event_type: e.event_type, event_date: e.event_date }));
}

/** '냄 2번 · 15만 원 / 받음 1번 · 5만 원' (금액을 모르는 기록은 횟수에만 센다) */
export function personSummary(list: LedgerEntry[]): string {
  const part = (d: LedgerEntry['direction'], label: string) => {
    const xs = list.filter((e) => e.direction === d);
    if (!xs.length) return null;
    const won = xs.reduce((s, e) => s + (e.amount ?? 0), 0);
    return `${label} ${xs.length}번${won ? ` · ${formatWonShort(won)}` : ''}`;
  };
  return [part('given', '냄'), part('received', '받음')].filter(Boolean).join(' / ') || '기록 없음';
}
