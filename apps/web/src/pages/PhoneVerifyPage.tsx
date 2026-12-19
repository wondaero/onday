import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { toE164KR } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { requireServer as requireSupabase } from '../lib/supabase';
import { fetchLinkRequests } from './LinkRequestsPage';
import { MatchingChoice, currentScope } from '../components/MatchingChoice';

/**
 * 전화번호 + 문자 인증 (비밀번호 없음).
 * 카카오로 로그인한 계정에 전화번호를 붙인다: auth.updateUser({ phone }) → OTP → verifyOtp(type: 'phone_change').
 * 인증이 끝나면 DB 트리거가 profiles.phone / phone_verified를 채운다.
 * 전제: Supabase Auth에 SMS 공급자(또는 Send SMS Hook)가 설정되어 있어야 한다 (docs/verification.md).
 */
export function PhoneVerifyPage() {
  const { session, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askMatching, setAskMatching] = useState(false);

  if (!session) return <Navigate to="/login" replace />;
  if (profile?.phone_verified && !askMatching) return <Navigate to="/host" replace />;

  const e164 = toE164KR(phone);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!e164) return setError('휴대전화 번호를 정확히 입력해 주세요.');
    setBusy(true);
    const { error } = await requireSupabase().auth.updateUser({ phone: e164 });
    setBusy(false);
    if (error) return setError('인증번호를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
    setError(null);
    setSent(true);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await requireSupabase().auth.verifyOtp({ phone: e164!, token: code.trim(), type: 'phone_change' });
    setBusy(false);
    if (error) return setError('인증번호가 맞지 않습니다.');
    // 아직 연동 범위(알리지 않음·모두·골라서)를 정하지 않았으면 여기서 고르게 한다 (미리 켜 두지 않음)
    if (currentScope(profile) == null) setAskMatching(true);
    await refreshProfile();
    if (currentScope(profile) != null) await afterMatching();
  }

  async function afterMatching() {
    const reqs = await fetchLinkRequests().catch(() => []);
    navigate(reqs.some((r) => r.status === 'pending') ? '/me/links' : '/host', { replace: true });
  }

  if (askMatching)
    return (
      <main className="page">
        <h1>인증되었어요</h1>
        <p className="muted">마지막으로 하나만 골라 주세요.</p>
        <MatchingChoice onDone={() => void afterMatching()} />
      </main>
    );

  return (
    <main className="page">
      <h1>전화번호 인증</h1>
      <p className="muted">
        지인이 장부에 내 번호로 적어 둔 기록이 내 계정에 연동되는 기준이 됩니다. 본인 번호인지 확인하려고 인증번호를 보냅니다 (다른 사람 번호로 남의 기록을 가져가지 못하게). 비밀번호는 없습니다.
      </p>
      {!sent ? (
        <form className="card" onSubmit={send}>
          <label className="field">
            <span>휴대전화 번호</span>
            <input className="input" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="010-1234-5678" />
          </label>
          {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            인증번호 받기
          </button>
        </form>
      ) : (
        <form className="card" onSubmit={verify}>
          <label className="field">
            <span>인증번호 6자리</span>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
          </label>
          {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy || code.trim().length < 6}>
            확인
          </button>
        </form>
      )}
      <Link className="btn btn-ghost btn-block" to="/host">
        나중에 하기
      </Link>
    </main>
  );
}
