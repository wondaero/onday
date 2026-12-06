import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/**
 * 무한 스크롤: 한 쪽씩 불러오고, 목록 끝 표시(sentinel)가 보이면 다음 쪽.
 *  - deps가 바뀌면(검색어·거르기) 처음부터. 늦게 온 예전 응답은 버린다.
 *  - root: 스크롤 상자 안의 목록이면 그 상자 (없으면 화면 기준)
 *  - Supabase는 한 요청에 최대 1000행만 주므로, 목록은 늘 이렇게 나눠 받는다.
 */
export function usePaged<T>(
  load: (from: number) => Promise<T[]>,
  deps: unknown[],
  opts: { pageSize?: number; root?: RefObject<Element | null> } = {},
) {
  const pageSize = opts.pageSize ?? 30;
  const [items, setItems] = useState<T[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const reqId = useRef(0);
  const sentinel = useRef<Element | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const fetchPage = useCallback(
    async (from: number) => {
      const id = ++reqId.current;
      setBusy(true);
      setFailed(false);
      try {
        const page = await loadRef.current(from);
        if (id !== reqId.current) return;
        setItems((prev) => (from === 0 ? page : [...prev, ...page]));
        setDone(page.length < pageSize);
      } catch {
        if (id === reqId.current) setFailed(true);
      } finally {
        if (id === reqId.current) setBusy(false);
      }
    },
    [pageSize],
  );

  // 처음부터 (검색어·거르기가 바뀌거나 reset)
  useEffect(() => {
    setDone(false);
    void fetchPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);

  // 끝 표시가 보이면 다음 쪽
  useEffect(() => {
    const el = sentinel.current;
    if (!el || done || busy || failed) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void fetchPage(items.length), {
      root: opts.root?.current ?? null,
      rootMargin: '0px 0px 200px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [items.length, done, busy, failed, fetchPage, opts.root]);

  return {
    items,
    setItems,
    done,
    busy,
    failed,
    /** 목록 맨 끝 빈 칸에 붙인다: <li ref={endRef} /> */
    endRef: (el: Element | null) => {
      sentinel.current = el;
    },
    /** 다시 처음부터 (고친 뒤) */
    reset: () => setVersion((v) => v + 1),
    /** 실패한 쪽 다시 */
    retry: () => void fetchPage(items.length),
  };
}
