import { Link } from 'react-router';
import { REAL_HOME } from '../lib/mode';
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
      ['/host', '달력 (첫 화면)', '다녀온 곳 금액 묻기'],
      ['/host/records/new', '지난 기록 적기 (낸 돈)', '장부 이름 고르기'],
      ['/host/import', '엑셀로 옮기기', '메뉴'],
      ['/host/people', '지인 목록', '이름·관계 고치기 · 알림 제외 · 합치기 · 지우기'],
      ['/me/links', '나를 장부에 적어 둔 분 확인', '가입했을 때'],
    ],
  },
  {
    title: '행사 주최',
    items: [
      ['/host/events', '내 행사 목록'],
      ['/host/events/new', '행사 등록', '저장하면 알릴 분 고르기로'],
      ['/host/events/demo/notify?first=1', '알릴 분 고르기', '행사 등록 직후'],
      ['/host/events/demo', '측별 QR · 공동 관리 초대', '신랑'],
      ['/host/events/demo/edit', '행사 수정 · 계좌 관리자 넘기기', '신랑'],
      ['/host/join/demo', '초대 링크를 받은 화면', '신부'],
    ],
  },
];

/** 예시 모드(/dev) 첫 화면: 화면별 예시 바로가기. 여기서 여는 화면은 모두 예시 데이터이고 저장되지 않는다 */
export function DevPage() {
  return (
    <main className="page">
      <h1>{BRAND.name} 예시 화면</h1>
      <p className="small muted">
        여기서 여는 화면은 모두 예시 데이터이고 저장되지 않아요. <a href={REAL_HOME}>실제 서비스 처음으로</a>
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
