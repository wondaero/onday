import { useState, type ReactNode } from 'react';
import { Sheet } from './Sheet';
import { useAuth } from '../lib/auth';
import { LOCAL, REAL_HOME, setLocalMode } from '../lib/mode';
import { askPersist, clearLocal, localCounts } from '../lib/local';
import { moveLocalToAccount } from '../lib/localMove';
import { serverClient } from '../lib/supabase';
import { isStandalone } from '../lib/platform';

/**
 * 로그인 없이 이용 (기기 저장 모드) 화면 조각.
 * 결정(2026-12-19 사용자): 처음 화면 '로그인 없이 이용하기' → 비교 안내 창 → [로그인 없이 이용] / [카카오로 로그인].
 * 기기 기록은 로그인하면 계정으로 옮길지 묻는다 (LocalMoveSheet).
 */

/** 로그인 / 로그인 없이 비교 (안내 창 본문) */
export function LocalCompare() {
  const ios = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <>
      <table className="compare-table">
        <thead>
          <tr>
            <th scope="col"></th>
            <th scope="col">로그인 없이</th>
            <th scope="col">카카오 로그인</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">저장 위치</th>
            <td>이 기기에만</td>
            <td>내 계정 (서버)</td>
          </tr>
          <tr>
            <th scope="row">폰 바꾸기·앱 데이터 삭제</th>
            <td>기록이 사라져요</td>
            <td>그대로 남아요</td>
          </tr>
          <tr>
            <th scope="row">보낸·받은 마음 기록, 달력, 지인</th>
            <td>돼요</td>
            <td>돼요</td>
          </tr>
          <tr>
            <th scope="row">내 경조사(QR로 마음 받기), 소식 알리기, 알림</th>
            <td>안 돼요</td>
            <td>돼요</td>
          </tr>
        </tbody>
      </table>
      <p className="small muted" style={{ margin: 'var(--space-3) 0 0' }}>
        로그인 없이 적은 기록은 나중에 카카오로 로그인하면 내 계정으로 옮길 수 있어요.
        {ios && ' 아이폰은 홈 화면에 추가해 두어야 기록이 안전하게 남아요.'}
      </p>
    </>
  );
}

/** 처음 화면의 '로그인 없이 이용하기' 링크 + 비교 안내 창 */
export function LocalStartLink({ from }: { from: string }) {
  const { signInWithKakao } = useAuth();
  const [open, setOpen] = useState(false);
  const start = async () => {
    setLocalMode(true);
    await askPersist();
    // 모드는 페이지를 열 때 정해진다: 새로 연다
    window.location.assign(`${REAL_HOME}host`);
  };
  return (
    <>
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>
        로그인 없이 이용하기
      </button>
      {open && (
        <Sheet title="로그인 없이 이용할까요?" onClose={() => setOpen(false)}>
          <p style={{ marginTop: 0 }}>
            로그인 없이 쓰면 <b>기록용</b>이고, 적은 내용은 <b>이 기기에만</b> 저장돼요.
          </p>
          <LocalCompare />
          <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
            <button type="button" className="btn btn-block" onClick={() => void start()}>
              로그인 없이 이용
            </button>
            <button type="button" className="btn btn-kakao btn-block" onClick={() => void signInWithKakao(from)}>
              카카오로 로그인
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** 로그인 없이 이용 중일 때 로그인이 필요한 화면 */
export function NeedAccount({ children, what }: { children: ReactNode; what?: string }) {
  const { signInWithKakao } = useAuth();
  if (!LOCAL) return <>{children}</>;
  return (
    <main className="page">
      <h1>로그인이 필요해요</h1>
      <div className="card stack">
        <p style={{ margin: 0 }}>
          <b>{what ?? '이 기능'}</b> 기능은 서버에 저장해야 해서 카카오로 로그인해야 쓸 수 있어요. 지금까지 이 기기에 적은 기록은 로그인한 뒤 내 계정으로 옮길 수 있어요.
        </p>
        <button type="button" className="btn btn-kakao btn-block" onClick={() => void signInWithKakao('/host')}>
          카카오로 로그인
        </button>
      </div>
    </main>
  );
}

/** 상단 띠: 로그인 없이 이용 중 */
export function LocalBanner() {
  const { signInWithKakao } = useAuth();
  if (!LOCAL) return null;
  return (
    <p className="demo-banner" role="status">
      이 기기에만 저장 중{!isStandalone() && /iphone|ipad|ipod/i.test(navigator.userAgent) ? ' · 홈 화면에 추가 권장' : ''} ·{' '}
      <button type="button" className="link-btn" onClick={() => void signInWithKakao('/host')}>
        카카오로 로그인
      </button>
    </p>
  );
}

/**
 * 로그인한 뒤: 이 기기에 로그인 없이 적은 기록이 있으면 계정으로 옮길지 묻는다.
 * [나중에]는 이번 방문 동안만 묻지 않는다 (기기 기록은 그대로 둔다).
 */
export function LocalMoveSheet() {
  const { session } = useAuth();
  const [later, setLater] = useState(() => sessionStorage.getItem(MOVE_LATER) === '1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [n] = useState(() => (LOCAL ? { entries: 0, items: 0 } : localCounts()));
  if (LOCAL || !session || later || !serverClient || n.entries + n.items === 0) return null;

  const close = () => {
    sessionStorage.setItem(MOVE_LATER, '1');
    setLater(true);
  };
  const move = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await moveLocalToAccount(serverClient!, session.user.id);
      alert(`기록 ${r.entries}건${r.items ? `, 일정 ${r.items}건` : ''}을 내 계정으로 옮겼어요.`);
      window.location.reload();
    } catch {
      setBusy(false);
      setError('옮기다가 멈췄어요. 다시 누르면 이어서 옮겨요 (이미 옮긴 것은 건너뛰어요).');
    }
  };
  const discard = () => {
    if (!confirm('이 기기의 기록을 옮기지 않고 지울까요? 지우면 되돌릴 수 없어요.')) return;
    clearLocal();
    setLater(true);
  };
  return (
    <Sheet title="이 기기에 적어 둔 기록이 있어요" onClose={close}>
      <p style={{ marginTop: 0 }}>
        로그인 없이 적은 기록 <b>{n.entries}건</b>
        {n.items > 0 && <>, 지인 경조사 일정 <b>{n.items}건</b></>}이 이 기기에 있어요. 내 계정으로 옮길까요?
      </p>
      <p className="small muted">
        옮기면 폰을 바꿔도 남고, 이 기기의 기록은 지워져요. 번호를 적은 분은 계정에 같은 번호·이름의 지인이 있으면 그분 기록에 붙어요.
      </p>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="row btn-pair">
        <button type="button" className="btn" onClick={close} disabled={busy}>
          나중에
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void move()} disabled={busy}>
          {busy ? '옮기는 중…' : '옮기기'}
        </button>
      </div>
      <p className="login-alt small">
        <button type="button" className="link-btn" onClick={discard} disabled={busy}>
          옮기지 않고 기기 기록 지우기
        </button>
      </p>
    </Sheet>
  );
}
const MOVE_LATER = 'onday.localMoveLater';
