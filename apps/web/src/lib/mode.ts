/**
 * 예시 모드: 주소가 {base}dev 로 시작하면 예시 데이터로만 동작한다 (저장 안 됨).
 * 그 밖의 주소는 실제 서비스. 서버(Supabase)가 없으면 '준비 중' 안내를 띄운다.
 * 모드는 페이지를 처음 열 때 정해진다. 예시 ↔ 실제를 오가는 링크는 <a href>로 새로 연다.
 */
const BASE = import.meta.env.BASE_URL; // '/', '/onday/' 처럼 항상 '/'로 끝난다

export const DEMO = typeof window !== 'undefined' && (window.location.pathname + '/').startsWith(`${BASE}dev/`);

/** 서버 설정이 있는 배포인지 */
export const SERVER_READY = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);

/** 예시(/dev)를 열어 둘지: 서버 없는 미리보기에서는 항상, 실제 서비스에서는 VITE_SHOW_DEV=true일 때만 */
export const SHOW_DEV = !SERVER_READY || import.meta.env.VITE_SHOW_DEV === 'true';

/** 예시 ↔ 실제 전환용 전체 경로 (라우터 밖, 새로 열기) */
export const REAL_HOME = BASE;
export const DEMO_HOME = `${BASE}dev`;
