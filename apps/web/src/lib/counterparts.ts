import { isOlderThanYears, normalizePhone, type HistoryLine, type LedgerEntry } from '@onday/shared';

/** 장부를 거래 상대 단위로 묶은 것 (명단 선택 화면용) */
export interface Counterpart {
  key: string;
  name: string;
  phone: string | null;
  profileId: string | null;
  group: string | null;
  lastGiven: LedgerEntry | null; // 내가 준 가장 최근 기록
  lastReceived: LedgerEntry | null; // 내가 받은 가장 최근 기록
  lastDate: string | null;
  stale: boolean; // 마지막 교류 5년 초과
  entries: LedgerEntry[];
}

/**
 * 같은 사람 판정: 가입자 id > 전화번호 > 이름+관계.
 * 이름만 있는 기록은 관계(그룹)까지 같아야 같은 사람으로 본다. 동명이인은 관계를 달리 적어 구분한다.
 * 입력 화면에서는 장부에 있는 사람을 골라 이름·관계를 그대로 복사하므로 같은 사람이 갈라지지 않는다.
 */
function keyOf(e: LedgerEntry): string {
  if (e.counterpart_profile_id) return `p:${e.counterpart_profile_id}`;
  if (e.counterpart_phone) return `t:${normalizePhone(e.counterpart_phone)}`;
  return `n:${e.counterpart_name.trim()}|${e.group_label?.trim() ?? ''}`;
}

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at;
const newer = (a: LedgerEntry | null, b: LedgerEntry) => (!a || dateOf(b) > dateOf(a) ? b : a);

export function groupCounterparts(entries: LedgerEntry[], now = new Date()): Counterpart[] {
  const map = new Map<string, Counterpart>();
  for (const e of entries) {
    const k = keyOf(e);
    const c =
      map.get(k) ??
      ({ key: k, name: e.counterpart_name, phone: null, profileId: null, group: null, lastGiven: null, lastReceived: null, lastDate: null, stale: false, entries: [] } as Counterpart);
    c.entries.push(e);
    c.phone ??= e.counterpart_phone;
    c.profileId ??= e.counterpart_profile_id;
    c.group ??= e.group_label;
    if (e.direction === 'given') c.lastGiven = newer(c.lastGiven, e);
    else c.lastReceived = newer(c.lastReceived, e);
    if (!c.lastDate || dateOf(e) > c.lastDate) c.lastDate = dateOf(e);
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
