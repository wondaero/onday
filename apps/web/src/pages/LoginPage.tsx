import { Navigate, useLocation } from 'react-router';
import { BRAND } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';

/** 주최자 로그인. MVP: 카카오만. 이메일/비밀번호 가입은 만들지 않는다. */
export function LoginPage() {
  const { session, signInWithKakao } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/host';
  if (session) return <Navigate to={from} replace />;

  return (
    <main className="page">
      <h1 style={{ color: 'var(--color-primary)' }}>{BRAND.name}</h1>
      <p className="muted">마음을 기억하다</p>
      <div className="card stack">
        <p>경조사를 등록하고 장부를 관리하려면 로그인해 주세요.</p>
        <button className="btn btn-kakao btn-block" onClick={() => void signInWithKakao(from)} disabled={!supabase}>
          카카오로 시작하기
        </button>
        <p className="small muted">로그인 후 전화번호 인증을 한 번 진행합니다. 전화번호는 주고받은 분들을 연결하는 데에만 씁니다.</p>
      </div>
    </main>
  );
}
