/**
 * 송금 버튼 정책. 근거는 docs/verification.md 참고.
 *
 * - 토스·카카오페이: 우리가 링크를 "생성"하지 않는다. 주최자가 각 앱에서 직접 만든
 *   본인 송금 링크(토스 송금 링크, 카카오페이 송금코드 링크)를 붙여 넣으면 그 링크를 연다.
 *   공식 문서로 금액·계좌를 미리 채우는 스펙을 확인하지 못했기 때문이다.
 * - 일반 은행: 계좌번호 복사만 제공한다. 은행 앱을 계좌가 채워진 상태로 여는 공식 방법은 확인되지 않았다.
 * - 앱 내 직접 이체는 만들지 않는다.
 */

const ALLOWED_TOSS_HOSTS = ['toss.me', 'toss.im'];
const ALLOWED_KAKAOPAY_HOSTS = ['qr.kakaopay.com'];

function hostMatches(url: URL, hosts: string[]): boolean {
  return hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}

/**
 * 주최자가 붙여 넣은 송금 링크를 검증한다. https + 알려진 도메인만 허용해서
 * 하객이 엉뚱한(피싱) 링크로 이동하는 것을 막는다. 통과 못 하면 null.
 */
export function sanitizeRemitLink(raw: string | null | undefined, kind: 'toss' | 'kakaopay'): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const hosts = kind === 'toss' ? ALLOWED_TOSS_HOSTS : ALLOWED_KAKAOPAY_HOSTS;
  return hostMatches(url, hosts) ? url.toString() : null;
}

/** 계좌 복사용 문자열: "국민은행 123-456-789 (홍길동)" */
export function accountCopyText(bank: string | null, account: string | null, holder: string | null): string {
  return [bank, account, holder ? `(${holder})` : null].filter(Boolean).join(' ');
}
