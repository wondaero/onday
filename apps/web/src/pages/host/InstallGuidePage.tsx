import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { subscribePush } from '../../lib/pwa';
import { canUseWebPush, detectPlatform, isStandalone } from '../../lib/platform';

/**
 * 기기별 설치·알림 안내.
 *  - iOS: 16.4 이상 + 홈 화면에 추가해야 웹 푸시 가능 → "공유 → 홈 화면에 추가" 단계 안내
 *  - Android: 브라우저 설치 메뉴 안내. (나중에 앱 설치 시 입금 알림 자동 기록 가능 — 안드로이드 한정)
 *  - 그 외: 브라우저 설치 안내
 */
export function InstallGuidePage() {
  const platform = detectPlatform();
  const standalone = isStandalone();
  const { session } = useAuth();
  const [pushState, setPushState] = useState<string | null>(null);

  return (
    <main className="page">
      <h1>앱처럼 쓰기</h1>

      {standalone ? (
        <p className="notice">홈 화면에서 실행 중입니다.</p>
      ) : platform === 'ios' ? (
        <section className="card">
          <h2>아이폰: 홈 화면에 추가</h2>
          <p className="small muted">아이폰은 홈 화면에 추가해야 새 소식 알림을 받을 수 있습니다 (iOS 16.4 이상).</p>
          <ol className="stack" style={{ paddingLeft: '1.25rem' }}>
            <li>
              Safari 아래쪽의 <b>공유 버튼</b>
              <ShareIcon /> 을 누르세요.
            </li>
            <li>
              목록을 내려 <b>홈 화면에 추가</b>
              <AddIcon /> 를 누르세요.
            </li>
            <li>
              오른쪽 위 <b>추가</b>를 누르면 홈 화면에 온데이 아이콘이 생깁니다.
            </li>
            <li>홈 화면의 온데이 아이콘으로 다시 열고, 아래 알림 켜기를 눌러 주세요.</li>
          </ol>
        </section>
      ) : platform === 'android' ? (
        <section className="card">
          <h2>안드로이드: 홈 화면에 설치</h2>
          <p>Chrome 오른쪽 위 메뉴(⋮)에서 <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누르세요.</p>
          <p className="small muted">나중에 출시될 안드로이드 앱에서는 은행 입금 알림을 읽어 받은 내역을 자동으로 맞춰 드릴 예정입니다.</p>
        </section>
      ) : (
        <section className="card">
          <h2>컴퓨터에서 설치</h2>
          <p>주소창 오른쪽의 설치 아이콘을 누르면 앱처럼 쓸 수 있습니다.</p>
        </section>
      )}

      <section className="card stack">
        <h2>새 소식 알림 받기</h2>
        <p className="small muted">하객이 "보냈어요"를 누르면 알려 드립니다.</p>
        <button
          className="btn btn-primary btn-block"
          disabled={!canUseWebPush() || !session}
          onClick={async () => {
            const r = await subscribePush(session!.user.id).catch(() => 'error');
            setPushState(
              { ok: '알림을 켰습니다.', denied: '알림이 차단되어 있습니다. 설정에서 허용해 주세요.', unsupported: '이 기기에서는 알림을 지원하지 않습니다.', no_key: '서버 설정(VAPID 키)이 아직 없습니다.', error: '알림을 켜지 못했습니다.' }[r] ?? r,
            );
          }}
        >
          알림 켜기
        </button>
        {!canUseWebPush() && platform === 'ios' && <p className="small muted">먼저 홈 화면에 추가한 뒤 그 아이콘으로 열어 주세요.</p>}
        {pushState && <p>{pushState}</p>}
      </section>
    </main>
  );
}

const ShareIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" style={{ verticalAlign: 'middle', margin: '0 4px' }}>
    <path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8" fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
);
const AddIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" style={{ verticalAlign: 'middle', margin: '0 4px' }}>
    <rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 8v8M8 12h8" stroke="currentColor" strokeWidth="2" />
  </svg>
);
