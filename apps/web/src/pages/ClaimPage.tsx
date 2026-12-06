import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { claimPendingContributions } from '../lib/api';
import { useAuth } from '../lib/auth';

/** 하객이 신고 후 카카오로 가입하고 돌아오는 곳: 이 기기에 보관된 신고를 내 장부에 연결한다. */
export function ClaimPage() {
  const { loading, session } = useAuth();
  const [claimed, setClaimed] = useState<number | null>(null);

  useEffect(() => {
    if (session) claimPendingContributions().then(setClaimed, () => setClaimed(0));
  }, [session]);

  if (loading) return <p className="page muted">불러오는 중…</p>;
  if (!session) return <Navigate to="/login" replace state={{ from: '/me/claim' }} />;

  return (
    <main className="page">
      <div className="card stack">
        <h1>가입이 완료되었습니다</h1>
        {claimed === null ? (
          <p className="muted">기록을 연결하는 중…</p>
        ) : (
          <p>{claimed > 0 ? `보낸 마음 ${claimed}건을 내 장부에 남겼어요. 다음에 내 경조사 때 참고하세요.` : '연결할 기록이 없습니다.'}</p>
        )}
        <Link className="btn btn-primary btn-block" to="/host/events?view=going">
          보낸 마음 보기
        </Link>
      </div>
    </main>
  );
}
