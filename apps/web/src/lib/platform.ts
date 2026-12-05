/** 기기별 안내 문구 분기용 (설치 안내, 푸시 가능 여부 등) */

export type Platform = 'ios' | 'android' | 'other';

export function detectPlatform(ua = navigator.userAgent): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  // iPadOS 13+는 Mac처럼 보인다
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/** 홈 화면에 추가된 상태로 실행 중인지 */
export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iOS는 16.4 이상 + 홈 화면에 추가한 경우에만 웹 푸시 가능 */
export function canUseWebPush(): boolean {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return false;
  if (detectPlatform() === 'ios' && !isStandalone()) return false;
  return true;
}
