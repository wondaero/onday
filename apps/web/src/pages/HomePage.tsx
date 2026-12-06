import { Link } from 'react-router';
import { BRAND } from '@onday/shared';
import { Logo } from '../components/Logo';
import { DEMO_HOME, SHOW_DEV } from '../lib/mode';

const FEATURES: Array<{ title: string; body: string }> = [
  {
    title: '청첩장에 QR 하나',
    body: '신랑·신부·혼주처럼 측마다 QR이 따로 나와요. 하객이 찍으면 그 측 계좌가 바로 보여서 계좌를 헷갈릴 일이 없어요.',
  },
  {
    title: '누가 얼마 했는지 자동으로',
    body: '하객이 "보낸 기록"을 남기면 내 장부에 차곡차곡 쌓여요. 봉투로 직접 낸 분도 기록할 수 있어요.',
  },
  {
    title: '다음 경조사 때 꺼내 보기',
    body: '받은 만큼, 낸 만큼 한눈에. 다녀온 곳은 "얼마 하셨어요?"로 물어봐 줘서 빠뜨리지 않아요.',
  },
  {
    title: '종이 장부·엑셀도 한 번에',
    body: '예전에 적어 둔 기록은 엑셀로 올리면 끝. 언제든 엑셀로 다시 내려받을 수 있어요.',
  },
];

const STEPS = ['행사를 등록하고 측별 계좌를 적어요', 'QR을 청첩장에 넣거나 링크를 단체방에 보내요', '들어온 기록을 확인하면 장부에 남아요'];

const SAFETY = [
  '행사 전체 합계는 만들지 않아요. 금액은 그 계좌를 관리하는 사람만 봐요.',
  '온데이는 돈을 옮기지 않아요. 송금은 늘 쓰시던 은행 앱으로.',
  "하객이 남긴 '나만 보는 메모'는 주최 측도 볼 수 없어요.",
];

/** 메인 화면 (서비스 소개) */
export function HomePage() {
  return (
    <main className="landing">
      <header className="landing-hero">
        <div className="landing-inner">
          <p className="hero-brand">
            <Logo />
          </p>
          <h1>
            마음을
            <br />
            기억하다
          </h1>
          <p className="landing-lead">축의금·조의금, 누가 얼마 했는지 저절로 남는 경조사 장부</p>
          <div className="stack">
            <Link className="btn btn-primary btn-block" to="/host">
              시작하기
            </Link>
            <Link className="btn btn-block" to="/e/demo">
              하객 화면 미리 보기
            </Link>
          </div>
        </div>
      </header>

      <section className="landing-inner">
        <h2>이런 게 편해져요</h2>
        <div className="feature-grid">
          {FEATURES.map((f, i) => (
            <article key={f.title} className="card feature">
              <span className="feature-num" aria-hidden="true">
                {i + 1}
              </span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-inner">
        <h2>이렇게 써요</h2>
        <ol className="steps">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>

      <section className="landing-inner">
        <div className="card safety">
          <h2>돈 이야기라서, 더 조심해요</h2>
          <ul>
            {SAFETY.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <Link className="btn btn-primary btn-block" to="/host">
          시작하기
        </Link>
      </section>

      <footer className="landing-footer">
        <p>{BRAND.slogan}</p>
        <p>
          <Link to="/privacy">개인정보 처리방침</Link>
          {SHOW_DEV && (
            <>
              {' · '}
              <a href={DEMO_HOME}>예시 화면 둘러보기</a>
            </>
          )}
        </p>
      </footer>
    </main>
  );
}
