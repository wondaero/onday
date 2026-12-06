/**
 * 배포 위치(base)에 맞춘 경로 도우미.
 * Cloudflare Workers는 '/', GitHub Pages 미리보기는 '/onday/'에 올라간다 (VITE_BASE).
 */
import { DEMO } from './mode';

// 예시 모드면 모든 앱 경로가 {base}dev/ 아래에 있다 (QR·공유 링크도 예시 화면으로)
const BASE = import.meta.env.BASE_URL + (DEMO ? 'dev/' : ''); // 항상 '/'로 끝난다

/** 앱 내부 경로 → base가 붙은 경로. appPath('/e/abc') → '/onday/e/abc' */
export function appPath(path: string): string {
  return BASE + path.replace(/^\//, '');
}

/** 앱 내부 경로 → 공유용 전체 URL */
export function appUrl(path: string): string {
  return window.location.origin + appPath(path);
}

/** Worker API(/api/*)가 있는 배포인지. GitHub Pages(정적)에는 없다. */
export const HAS_API = import.meta.env.VITE_STATIC_PREVIEW !== 'true';

/** react-router basename */
export const ROUTER_BASENAME = BASE === '/' ? undefined : BASE.replace(/\/$/, '');
