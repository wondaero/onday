import type { CalendarItem, Category, Contact, ContactMerge, LedgerEntry } from '@onday/shared';

/**
 * 기기 저장소 (로그인 없이 이용). 장부 기록과 지인 경조사 일정만 둔다.
 * - 서버에 아무것도 보내지 않는다. 브라우저 데이터를 지우면 사라진다(안내 창에서 알린다).
 * - 로그인하면 lib/localMove.ts가 계정으로 옮긴다.
 * localStorage는 사이트당 약 5MB: 기록 하나가 수백 바이트라 1만 건 넘게 들어간다.
 */
const KEY = 'onday.localData';

export interface LocalData {
  v: 1;
  ledger: LedgerEntry[];
  items: CalendarItem[];
  /** 지인(사람 묶음). 서버 contacts와 같은 규칙으로 만든다 */
  contacts: Contact[];
  merges: ContactMerge[];
  /** 내 카테고리 */
  categories: Category[];
}

function read(): LocalData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as LocalData;
      if (d && Array.isArray(d.ledger) && Array.isArray(d.items)) return { ...d, contacts: d.contacts ?? [], merges: d.merges ?? [], categories: d.categories ?? [] };
    }
  } catch {
    /* 깨진 값은 빈 저장소로 */
  }
  return { v: 1, ledger: [], items: [], contacts: [], merges: [], categories: [] };
}

/** 화면들이 같이 쓰는 한 벌 (바꾼 뒤 saveLocal) */
export const localDb: LocalData = typeof window !== 'undefined' ? read() : { v: 1, ledger: [], items: [], contacts: [], merges: [], categories: [] };

const listeners = new Set<() => void>();
export function onLocalChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** 저장. 용량이 넘치면 false (화면에서 알린다) */
export function saveLocal(): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(localDb));
  } catch {
    return false;
  }
  listeners.forEach((f) => f());
  return true;
}

export function localCounts(): { entries: number; items: number } {
  const d = read();
  return { entries: d.ledger.length, items: d.items.length };
}

/** 옮긴 뒤 등: 기기 기록을 모두 지운다 */
export function clearLocal() {
  // 배열은 화면들이 같은 것을 잡고 있어 바꾸지 않고 비운다
  localDb.ledger.length = 0;
  localDb.items.length = 0;
  localDb.contacts.length = 0;
  localDb.merges.length = 0;
  localDb.categories.length = 0;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 무시 */
  }
  listeners.forEach((f) => f());
}

export const LOCAL_OWNER = 'local';
/**
 * 기기 기록의 id는 처음부터 UUID로 만든다: 계정으로 옮길 때 같은 id로 넣어서,
 * 옮기다 끊겨 다시 해도 이미 들어간 것은 건너뛴다(중복 없음).
 */
export const newLocalId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
export const nowIso = () => new Date().toISOString();

/** 브라우저에 '이 사이트 저장소를 지우지 말아 달라'고 요청한다 (허락 여부는 브라우저가 정한다) */
export async function askPersist(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/* ── 지인 경조사 일정 (기기 저장) ── */

/** 일정에서 연 마음 기록: 기록을 일정에 잇는다 (이어져야 '마음 기록하기'가 사라진다) */
export function linkLocalItem(itemId: string, entryId: string) {
  const it = localDb.items.find((x) => x.id === itemId);
  if (it) {
    it.ledger_entry_id = entryId;
    saveLocal();
  }
}

export function saveLocalItem(item: Omit<CalendarItem, 'id' | 'owner_id' | 'created_at'>): CalendarItem | null {
  const it: CalendarItem = { ...item, id: newLocalId(), owner_id: LOCAL_OWNER, created_at: nowIso() };
  localDb.items.push(it);
  return saveLocal() ? it : null;
}

export function dismissLocalItem(id: string) {
  const it = localDb.items.find((x) => x.id === id);
  if (it) {
    it.followup_dismissed = true;
    saveLocal();
  }
}

export function removeLocalItem(id: string) {
  const i = localDb.items.findIndex((x) => x.id === id);
  if (i >= 0) localDb.items.splice(i, 1);
  saveLocal();
}

/** 지난 일정 중 마음 기록이 없는 것 (서버 조회와 같은 조건: 행사 2시간 뒤 ~ 30일) */
export function localFollowups(): CalendarItem[] {
  const now = Date.now();
  return localDb.items
    .filter((c) => !c.ledger_entry_id && !c.followup_dismissed && Date.parse(c.starts_at) < now - 2 * 3600000 && Date.parse(c.starts_at) > now - 30 * 86400000)
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
}
