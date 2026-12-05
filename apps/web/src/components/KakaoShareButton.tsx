import { useEffect, useState, type CSSProperties } from 'react';
import { KAKAO_SHARE_ENABLED, loadKakao, shareToKakao, type KakaoShareInput } from '../lib/kakaoShare';

/**
 * 카카오톡으로 보내기. 설정(키·integrity)이 없거나 SDK를 못 불러오면 아무것도 그리지 않는다
 * (그 자리의 기본 공유·링크 복사 버튼이 대신한다).
 */
export function KakaoShareButton({ label = '카카오톡으로 보내기', className = 'btn', style, ...input }: KakaoShareInput & { label?: string; className?: string; style?: CSSProperties }) {
  const [sdk, setSdk] = useState<Awaited<ReturnType<typeof loadKakao>> | null>(null);
  useEffect(() => {
    if (!KAKAO_SHARE_ENABLED) return;
    let alive = true;
    loadKakao().then((k) => alive && setSdk(k), () => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!KAKAO_SHARE_ENABLED || !sdk) return null;
  return (
    <button
      type="button"
      className={className}
      style={{ background: '#FEE500', color: '#191919', borderColor: '#FEE500', ...style }}
      onClick={() => shareToKakao(sdk, input)}
    >
      {label}
    </button>
  );
}
