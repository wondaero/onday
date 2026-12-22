import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BRAND } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { isStandalone } from '../../lib/platform';
import { CONTACT_EMAIL } from '../PrivacyPage';
import { getTextSize, setTextSize, type TextSize } from '../../lib/textSize';
import { LOCAL, REAL_HOME, setLocalMode } from '../../lib/mode';

/** 메뉴 (헤더 오른쪽 ≡): 자주 쓰지 않는 설정·안내 */
export function MenuPage() {
  const { session, profile, signOut, signInWithKakao } = useAuth();
  const navigate = useNavigate();
  const [size, setSize] = useState<TextSize>(getTextSize);
  const toggleSize = () => {
    const next: TextSize = size === 'large' ? 'normal' : 'large';
    setTextSize(next);
    setSize(next);
  };

  return (
    <main className="page">
      <h1>메뉴</h1>
      {session && (
        <p className="muted">
          <b>{profile?.name ?? '회원'}</b>님으로 이용 중
        </p>
      )}

      <h2>장부</h2>
      <ul className="link-list">
        <li>
          <Link to="/host/stats">
            한 해 정리
            <small>해마다 보낸·받은 마음 모아 보기</small>
          </Link>
        </li>
        <li>
          <Link to="/host/categories">
            내 카테고리
            <small>생일·집들이처럼 '기타' 경조사를 묶는 이름</small>
          </Link>
        </li>
      </ul>

      <h2>설정</h2>
      <ul className="link-list">
        <li>
          <button type="button" className="switch-row" role="switch" aria-checked={size === 'large'} onClick={toggleSize}>
            <span>
              글자 크게
              <small>글자와 버튼을 한 단계 크게 보여 줘요</small>
            </span>
            <span className="switch" aria-hidden="true" />
          </button>
        </li>
        {!LOCAL && (
          <>
            <li>
              <Link to="/host/notifications/settings">알림 설정</Link>
            </li>
            <li>
              <Link to="/phone">{profile?.phone_verified ? '전화번호 · 서로 찾기 설정' : '전화번호 등록'}</Link>
            </li>
            <li>
              <Link to="/me/links">나를 장부에 적어 둔 분</Link>
            </li>
          </>
        )}
        <li>
          <Link to="/host/import">
            엑셀로 옮기기
            <small>예전에 보낸 마음 올리기 · 모든 기록 내려받기</small>
          </Link>
        </li>
        {!isStandalone() && (
          <li>
            <Link to="/host/install">앱처럼 쓰기 (홈 화면에 추가)</Link>
          </li>
        )}
      </ul>

      <h2>안내</h2>
      <ul className="link-list">
        <li>
          <Link to="/privacy">개인정보 처리방침</Link>
        </li>
        <li>
          <a href={`mailto:${CONTACT_EMAIL}`}>문의하기</a>
        </li>
      </ul>

      {LOCAL && (
        <>
          <h2>계정</h2>
          <p className="small muted" style={{ margin: '0 0 var(--space-2)' }}>
            지금은 로그인 없이 이 기기에만 저장하고 있어요. 로그인하면 기록을 내 계정으로 옮길 수 있어요.
          </p>
          <ul className="link-list">
            <li>
              <button type="button" className="plain" onClick={() => void signInWithKakao('/host')}>
                카카오로 로그인
              </button>
            </li>
            <li>
              <button
                type="button"
                className="plain"
                onClick={() => {
                  if (!confirm('로그인 없이 이용을 그만둘까요?\n이 기기에 적은 기록은 지우지 않고 남겨 둬요. 나중에 로그인하면 옮길 수 있어요.')) return;
                  setLocalMode(false);
                  window.location.assign(`${REAL_HOME}login`);
                }}
              >
                로그인 없이 이용 그만두기
              </button>
            </li>
          </ul>
        </>
      )}

      {supabase && session && (
        <>
          <h2>계정</h2>
          <ul className="link-list">
            <li>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  navigate('/', { replace: true });
                }}
              >
                로그아웃
              </button>
            </li>
          </ul>
          <p className="small" style={{ marginTop: 'var(--space-3)' }}>
            <Link to="/me/delete" className="muted">
              계정 삭제(탈퇴)
            </Link>
          </p>
        </>
      )}

      <p className="small muted" style={{ marginTop: 'var(--space-6)', textAlign: 'center' }}>
        {BRAND.slogan}
      </p>
    </main>
  );
}
