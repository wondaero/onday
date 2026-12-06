import { useEffect, useState } from 'react';

/** 입력이 멈추고 0.3초 뒤의 값 (글자마다 서버에 묻지 않게) */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
