import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@onday/shared';
import { serverClient as supabase } from './supabase';
import { appUrl } from './url';
import { DEMO, DEMO_HOME, LOCAL, REAL_HOME, SHOW_DEV, setLocalMode } from './mode';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
  signInWithKakao: (redirectPath?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  async function loadProfile(s: Session | null) {
    if (!supabase || !s) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      void loadProfile(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const value: AuthState = {
    loading,
    session,
    profile,
    refreshProfile: () => loadProfile(session),
    async signInWithKakao(redirectPath = '/host') {
      if (!supabase) return;
      // 로그인 없이 쓰던 기기: 모드를 끄고(기기 기록은 남김) 로그인 뒤 계정으로 옮길지 묻는다
      setLocalMode(false);
      await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: { redirectTo: appUrl(redirectPath) },
      });
    },
    async signOut() {
      await supabase?.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/**
 * 주최자 화면 보호: 로그인 필수. 전화번호 인증은 기본 선택 (대시보드에서 권유).
 * 문자 공급자 설정 전에도 카카오 로그인만으로 쓸 수 있게 한다.
 * VITE_REQUIRE_PHONE=true 로 빌드하면 다시 필수가 된다.
 */
const REQUIRE_PHONE = import.meta.env.VITE_REQUIRE_PHONE === 'true';

export function RequireHost({ children }: { children: ReactNode }) {
  const { loading, session, profile } = useAuth();
  const location = useLocation();
  if (DEMO) return <>{children}</>; // 예시 모드(/dev): 로그인 없이 예시 데이터
  if (LOCAL) return <>{children}</>; // 로그인 없이 이용: 기기 저장소
  if (!supabase) return <ServerNotReady />;
  if (loading) return <p className="page muted">불러오는 중…</p>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (REQUIRE_PHONE && profile && !profile.phone_verified) return <Navigate to="/phone" replace />;
  return <>{children}</>;
}

/** 실제 주소인데 서버가 아직 연결되지 않은 배포 (미리보기 사이트 등) */
export function ServerNotReady() {
  return (
    <main className="page">
      <h1>준비 중이에요</h1>
      <p>아직 서버가 연결되지 않아 로그인하고 저장할 수 없어요.</p>
      {SHOW_DEV && (
        <a className="btn btn-primary btn-block" href={DEMO_HOME}>
          예시 화면으로 둘러보기
        </a>
      )}
      <a className="btn btn-block" href={REAL_HOME} style={{ marginTop: 'var(--space-3)' }}>
        처음으로
      </a>
    </main>
  );
}

/** 로그인이 필요한 화면 묶음 앞: 실제 주소인데 서버가 없으면 막는다 */
export function ServerGate({ children }: { children: ReactNode }) {
  if (!DEMO && !supabase) return <ServerNotReady />;
  return <>{children}</>;
}
