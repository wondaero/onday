import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@onday/shared';
import { supabase } from './supabase';
import { appUrl } from './url';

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
  if (!supabase) return <>{children}</>; // 미연결 상태에서는 화면 뼈대를 그대로 보여준다 (개발용)
  if (loading) return <p className="page muted">불러오는 중…</p>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (REQUIRE_PHONE && profile && !profile.phone_verified) return <Navigate to="/phone" replace />;
  return <>{children}</>;
}
