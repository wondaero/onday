/**
 * 카카오톡 공유 (Kakao JavaScript SDK v2, Kakao.Share.sendDefault).
 * 사용자가 카카오톡에서 직접 친구·채팅방을 골라 보낸다. 친구 목록·메시지 API와 달리 권한 심사가 필요 없다.
 *
 * 필요한 빌드 변수 (둘 다 있어야 버튼이 보인다):
 *  - VITE_KAKAO_JS_KEY: 카카오 개발자 앱의 JavaScript 키 (공개돼도 되는 키, 등록한 도메인에서만 동작)
 *  - VITE_KAKAO_SDK_INTEGRITY: 공식 다운로드 페이지에 있는 그 버전의 integrity 값 (SRI)
 *  - VITE_KAKAO_SDK_VERSION: 선택. 기본 2.8.3 (2026-12 기준 공식 다운로드 페이지 최신으로 검색됨, 확인 필요)
 * integrity 값은 추측하지 않는다. 이 작업 환경에서는 카카오 CDN·문서에 접근할 수 없어 직접 계산하지 못했다.
 * 카카오 개발자 콘솔 [플랫폼 > Web > 사이트 도메인]에 배포 도메인을 등록해야 공유 링크가 열린다.
 */

interface KakaoLink {
  mobileWebUrl: string;
  webUrl: string;
}
interface KakaoSdk {
  init(key: string): void;
  isInitialized(): boolean;
  /** 연결 끊기(탈퇴)에 쓴다: 로그인 직후 받은 카카오 토큰을 넣고 /v1/user/unlink 호출 */
  Auth: { setAccessToken(token: string): void };
  API: { request(settings: { url: string }): Promise<unknown> };
  Share: {
    sendDefault(settings: {
      objectType: 'feed';
      content: { title: string; description?: string; imageUrl: string; link: KakaoLink };
      buttons?: Array<{ title: string; link: KakaoLink }>;
    }): void;
  };
}
declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

const KEY = import.meta.env.VITE_KAKAO_JS_KEY as string | undefined;
const INTEGRITY = import.meta.env.VITE_KAKAO_SDK_INTEGRITY as string | undefined;
const VERSION = (import.meta.env.VITE_KAKAO_SDK_VERSION as string | undefined) || '2.8.3';

export const KAKAO_SHARE_ENABLED = !!(KEY && INTEGRITY);
/** SDK를 쓸 수 있는지 (공유·연결 끊기 공통) */
export const KAKAO_SDK_ENABLED = KAKAO_SHARE_ENABLED;

let loading: Promise<KakaoSdk> | null = null;

/** SDK를 한 번만 불러오고 초기화한다. 버튼이 화면에 나타날 때 미리 불러 둔다 (누른 순간 바로 열리도록). */
export function loadKakao(): Promise<KakaoSdk> {
  if (!KAKAO_SHARE_ENABLED) return Promise.reject(new Error('kakao_share_disabled'));
  loading ??= new Promise<KakaoSdk>((resolve, reject) => {
    const done = () => {
      const k = window.Kakao;
      if (!k) return reject(new Error('kakao_sdk_missing'));
      if (!k.isInitialized()) k.init(KEY!);
      resolve(k);
    };
    if (window.Kakao) return done();
    const s = document.createElement('script');
    s.src = `https://t1.kakaocdn.net/kakao_js_sdk/${VERSION}/kakao.min.js`;
    s.integrity = INTEGRITY!;
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.onload = done;
    s.onerror = () => {
      loading = null;
      reject(new Error('kakao_sdk_load_failed'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export interface KakaoShareInput {
  title: string;
  description?: string;
  /** 절대 주소. 없으면 앱 아이콘 */
  imageUrl?: string;
  url: string;
  buttonTitle: string;
}

export function shareToKakao(k: KakaoSdk, input: KakaoShareInput): void {
  const link = { mobileWebUrl: input.url, webUrl: input.url };
  k.Share.sendDefault({
    objectType: 'feed',
    content: {
      title: input.title,
      description: input.description,
      imageUrl: input.imageUrl ?? new URL(`${import.meta.env.BASE_URL}icons/icon-512.png`, window.location.origin).href,
      link,
    },
    buttons: [{ title: input.buttonTitle, link }],
  });
}
