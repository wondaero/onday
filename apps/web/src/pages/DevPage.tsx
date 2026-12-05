import { Link, Navigate } from 'react-router';
import { supabase } from '../lib/supabase';
import { BRAND } from '@onday/shared';

const DEMOS: Array<{ title: string; items: Array<[to: string, label: string, sub?: string]> }> = [
  {
    title: '하객 · 알림 받는 분',
    items: [
      ['/e/demo', '하객 화면', '결혼식'],
      ['/e/demo?s=br', '신부 QR로 들어온 하객 화면'],
      ['/e/demo-after', '결혼식이 끝난 뒤 하객 화면', '대표 사진 · 감사 인사'],
      ['/e/demo-funeral', '조문객 화면', '장례식'],
      ['/i/demo', '알림 받는 분 화면', '결혼식'],
      ['/i/demo-funeral', '알림 받는 분 화면', '장례식'],
    ],
  },
  {
    title: '내 장부 · 달력',
    items: [
      ['/host', '홈', '다녀온 곳 금액 묻기'],
      ['/host/ledger?new=1', '다른 행사에 낸 돈 기록', '장부 이름 고르기'],
      ['/host/calendar', '달력'],
      ['/me/links', '나를 장부에 적어 둔 분 확인', '가입했을 때'],
    ],
  },
  {
    title: '행사 주최',
    items: [
      ['/host/events/new', '행사 등록'],
      ['/host/events/demo', '측별 QR · 공동 관리 초대', '신랑'],
      ['/host/events/demo/edit', '행사 수정 · 계좌 관리자 넘기기', '신랑'],
      ['/host/join/demo', '초대 링크를 받은 화면', '신부'],
    ],
  },
];

/** 미리보기에서만 열린다. 실제 서비스(Supabase 연결)에서는 VITE_SHOW_DEV=true일 때만 */
export const SHOW_DEV = !supabase || import.meta.env.VITE_SHOW_DEV === 'true';

/** 개발용: 화면별 예시 바로가기 (/dev) */
export function DevPage() {
  if (!SHOW_DEV) return <Navigate to="/" replace />;
  return (
    <main className="page">
      <h1>{BRAND.name} 화면 둘러보기 (개발용)</h1>
      <p className="small muted">
        <Link to="/">메인 화면으로</Link>
      </p>
      <p className="small muted">저장되지 않는 예시입니다.</p>
      {DEMOS.map((g) => (
        <section key={g.title} className="card">
          <h3 className="small muted" style={{ margin: 0 }}>
            {g.title}
          </h3>
          <ul className="link-list">
            {g.items.map(([to, label, sub]) => (
              <li key={to}>
                <Link to={to}>
                  <span>
                    {label}
                    {sub && <small>{sub}</small>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="footer-brand">
        <Link to="/privacy">개인정보 처리방침</Link>
      </p>
    </main>
  );
}
