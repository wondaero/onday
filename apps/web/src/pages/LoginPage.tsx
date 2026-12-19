import { Link, Navigate, useLocation } from 'react-router';
import { BRAND } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { serverClient as supabase } from '../lib/supabase';
import { LocalStartLink } from '../components/LocalMode';

/** 주최자 로그인. MVP: 카카오만. 이메일/비밀번호 가입은 만들지 않는다. */
export function LoginPage() {
  const { session, signInWithKakao } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/host';
  if (session) return <Navigate to={from} replace />;

  return (
    <main className="page">
      <h1 className="wordmark">{BRAND.name}</h1>
      <p className="muted">마음을 기억하다</p>
      <div className="card stack">
        <p>경조사를 등록하고 장부를 관리하려면 로그인해 주세요.</p>
        <button className="btn btn-kakao btn-block" onClick={() => void signInWithKakao(from)} disabled={!supabase}>
          카카오로 시작하기
        </button>
        <p className="small muted">
          전화번호 인증은 선택이에요. 로그인하면 <Link to="/privacy">개인정보 처리방침</Link>에 따라 정보가 처리됩니다.
        </p>
      </div>
      {supabase && (
        <p className="login-alt">
          <LocalStartLink from={from} />
        </p>
      )}
    </main>
  );
}
