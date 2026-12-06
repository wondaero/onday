import { useEffect, useRef, useState } from 'react';
import { requireSupabase, supabase } from '../lib/supabase';
import { demoStore } from '../pages/host/PeoplePage';
import { Sheet } from './Sheet';

/** 지인 고르기에 필요한 것만 (이름·관계) */
export interface ContactLite {
  id: string;
  name: string;
  group_label: string | null;
}

const PAGE = 30;
const COLS = 'id, name, group_label';

/** ilike의 % _ \ 를 글자 그대로 찾게 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** 한 쪽(30명) 불러오기. 이름순, q가 있으면 이름에 q가 들어간 분만 */
async function fetchPage(q: string, from: number): Promise<ContactLite[]> {
  if (!supabase) {
    const all = demoStore().contacts.filter((c) => !q || c.name.includes(q));
    return all.sort((a, b) => a.name.localeCompare(b.name, 'ko')).slice(from, from + PAGE);
  }
  let query = requireSupabase().from('contacts').select(COLS).order('name').order('id').range(from, from + PAGE - 1);
  if (q) query = query.ilike('name', `%${escapeLike(q)}%`);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ContactLite[];
}

/** 저장 전 같은 이름 확인 (이름 인덱스 사용, 최대 5건) */
export async function findSameName(name: string): Promise<ContactLite[]> {
  const n = name.trim();
  if (!n) return [];
  if (!supabase) return demoStore().contacts.filter((c) => c.name === n);
  const { data } = await requireSupabase().from('contacts').select(COLS).eq('name', n).limit(5);
  return (data ?? []) as ContactLite[];
}

/** 관계 셀렉트용: 내가 쓴 관계 이름만 */
export async function fetchMyGroups(): Promise<string[]> {
  if (!supabase) return [...new Set(demoStore().contacts.map((c) => c.group_label).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b, 'ko'));
  const { data } = await requireSupabase().rpc('my_contact_groups');
  return (data ?? []) as string[];
}

/**
 * 지인 찾기 팝업. 버튼을 눌렀을 때만 불러온다.
 *  - 30명씩, 목록 끝에 닿으면 다음 30명 (무한 스크롤)
 *  - 검색은 입력이 멈추고 0.3초 뒤 서버에 (늦게 온 예전 응답은 버린다)
 */
export function ContactPickerSheet({ initialQuery = '', onPick, onClose }: { initialQuery?: string; onPick: (c: ContactLite) => void; onClose: () => void }) {
  const [q, setQ] = useState(initialQuery.trim());
  const [items, setItems] = useState<ContactLite[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const reqId = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);

  async function load(query: string, from: number) {
    const id = ++reqId.current;
    setBusy(true);
    setFailed(false);
    try {
      const page = await fetchPage(query, from);
      if (id !== reqId.current) return; // 그사이 검색어가 바뀜
      setItems((prev) => (from === 0 ? page : [...prev, ...page]));
      setDone(page.length < PAGE);
    } catch {
      if (id === reqId.current) setFailed(true);
    } finally {
      if (id === reqId.current) setBusy(false);
    }
  }

  // 검색어가 바뀌면 0.3초 뒤 처음부터
  useEffect(() => {
    const t = setTimeout(() => void load(q.trim(), 0), q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // 목록 끝이 보이면 다음 쪽
  useEffect(() => {
    const el = end.current;
    if (!el || done || busy || failed) return;
    // 목록 상자 안에서 끝 표시가 보일 때만 (상자 밖 화면 기준이면 늘 보여서 전부 불러오게 된다)
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) void load(q.trim(), items.length);
      },
      { root: list.current, rootMargin: '0px 0px 120px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, done, busy, failed, q]);

  return (
    <Sheet title="지인 찾기" onClose={onClose}>
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 찾기" aria-label="지인 이름 찾기" autoFocus />
      <ul ref={list} className="list contact-picker" aria-label="지인 목록">
        {items.map((c) => (
          <li key={c.id} style={{ padding: 0 }}>
            <button type="button" className="btn btn-ghost btn-block contact-picker-row" onClick={() => onPick(c)}>
              <b>{c.name}</b> {c.group_label && <span className="badge">{c.group_label}</span>}
            </button>
          </li>
        ))}
        <li ref={end} aria-hidden="true" style={{ height: 1, padding: 0, border: 0 }} />
      </ul>
      {failed && (
        <p className="small" role="alert">
          불러오지 못했어요.{' '}
          <button type="button" className="link-btn small" onClick={() => void load(q.trim(), items.length)}>
            다시 시도
          </button>
        </p>
      )}
      {!busy && !failed && items.length === 0 && <p className="small muted">{q ? `'${q}' 이름의 지인이 없어요. 닫고 이름을 직접 적어 주세요.` : '아직 지인이 없어요.'}</p>}
      {busy && <p className="small muted">불러오는 중…</p>}
    </Sheet>
  );
}
