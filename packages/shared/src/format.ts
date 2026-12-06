/** 금액·날짜·입력값 처리 유틸. 브라우저와 Worker 양쪽에서 쓴다. */

/** "100,000" / "10만" / "5만5천" 같은 입력을 원 단위 숫자로. 읽을 수 없으면 null. */
export function parseAmount(input: string): number | null {
  const t = input.replace(/[\s,원]/g, '');
  // "10만", "5만5천", "1억" 처럼 한글 단위로 적은 금액 (50~60대 사용자가 흔히 쓰는 방식)
  if (/[억만천]/.test(t)) {
    const m = /^(?:(\d+)억)?(?:(\d+)만)?(?:(\d+)천)?(\d+)?$/.exec(t);
    if (!m || !m.slice(1).some(Boolean)) return null;
    const [, eok = '0', man = '0', cheon = '0', rest = '0'] = m;
    const n = Number(eok) * 1e8 + Number(man) * 1e4 + Number(cheon) * 1e3 + Number(rest);
    return Number.isSafeInteger(n) ? n : null;
  }
  const digits = input.replace(/[^0-9]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** 100000 → "100,000원" */
export function formatWon(amount: number): string {
  return `${amount.toLocaleString('ko-KR')}원`;
}

/** 100000 → "10만 원", 150000 → "15만 원", 12345 → "12,345원" */
export function formatWonShort(amount: number): string {
  if (amount >= 10_000 && amount % 10_000 === 0) {
    return `${(amount / 10_000).toLocaleString('ko-KR')}만 원`;
  }
  return formatWon(amount);
}

/** 전화번호에서 숫자만 남긴다. 신원 연결 키로 쓰므로 저장 전에 반드시 정규화한다. */
export function normalizePhone(input: string): string {
  return input.replace(/[^0-9]/g, '');
}

/** 01012345678 → 010-1234-5678 (표시용) */
export function formatPhone(digits: string): string {
  const d = normalizePhone(digits);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

/** 한국 휴대전화(010) 번호를 E.164(+8210...)로. Supabase Auth 전화 인증에 넘길 형식. */
export function toE164KR(input: string): string | null {
  const d = normalizePhone(input);
  if (/^01[016789]\d{7,8}$/.test(d)) return `+82${d.slice(1)}`;
  return null;
}

/** 마지막 교류가 n년보다 오래됐는지 (명단 선택 화면의 ⚠ 표시) */
export function isOlderThanYears(dateIso: string, years: number, now = new Date()): boolean {
  const d = new Date(dateIso);
  const limit = new Date(now);
  limit.setFullYear(limit.getFullYear() - years);
  return d < limit;
}

/** 한국 시간 기준 날짜 키 "2027-05-01" (달력 칸 매칭용) */
export function kstDateKey(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** 금액을 한글 단위로 읽기: 75000 → "7만 5천 원", 1250000 → "125만 원", 120000000 → "1억 2,000만 원" */
export function readWonKorean(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0원';
  const eok = Math.floor(amount / 100_000_000);
  const man = Math.floor((amount % 100_000_000) / 10_000);
  const rest = amount % 10_000;
  const parts: string[] = [];
  if (eok) parts.push(`${eok.toLocaleString('ko-KR')}억`);
  if (man) parts.push(`${man.toLocaleString('ko-KR')}만`);
  if (rest) parts.push(rest % 1000 === 0 ? `${rest / 1000}천` : rest.toLocaleString('ko-KR'));
  const last = parts[parts.length - 1] ?? '';
  return /\d$/.test(last) ? `${parts.join(' ')}원` : `${parts.join(' ')} 원`;
}
