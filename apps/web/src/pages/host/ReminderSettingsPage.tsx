import { useState } from 'react';
import { Link } from 'react-router';
import type { ReminderPrefs } from '@onday/shared';
import { useQuery } from '../../lib/useQuery';
import { loadPrefs, savePrefs } from '../../lib/reminders';
import { OffsetChips } from '../../components/ReminderCard';

/**
 * 알림 설정: 모든 행사 기본값만 (일정 알림 D-day / 매년 알림, 여러 개 고를 수 있다).
 * 행사별로 따로 정하기는 그 경조사에서 (components/ReminderCard). 불러오기: 기본값 1행.
 */
export function ReminderSettingsPage() {
  const { data: prefs, setData } = useQuery(loadPrefs, []);
  const [saved, setSaved] = useState<string | null>(null);

  if (!prefs) return <p className="page muted">불러오는 중…</p>;

  async function setPrefs(p: ReminderPrefs) {
    setData(p);
    const ok = await savePrefs(p);
    setSaved(ok ? '저장했어요' : '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    window.setTimeout(() => setSaved(null), 1800);
  }

  return (
    <main className="page">
      <p className="small">
        <Link to="/host/notifications">‹ 알림</Link>
      </p>
      <h1>알림 설정</h1>

      <section className="card">
        <h2>일정 알림</h2>
        <p className="small muted">행사 날짜 전에 알려 드려요. 여러 개 고를 수 있고, 모든 행사에 적용돼요.</p>
        <OffsetChips value={prefs.dday} onChange={(v) => void setPrefs({ ...prefs, dday: v })} label="일정 알림" />
      </section>

      <section className="card">
        <h2>매년 알림</h2>
        <p className="small muted">기일·결혼기념일처럼 해마다 같은 날 기준으로 알려 드려요. 예: '1주 전'은 매년 그날 1주 전.</p>
        <OffsetChips value={prefs.annual} onChange={(v) => void setPrefs({ ...prefs, annual: v })} label="매년 알림" />
        <p className="small muted" style={{ marginTop: 'var(--space-3)' }}>
          양력 날짜 기준이에요. 음력 기일은 아직 지원하지 않아요.
        </p>
      </section>

      <p className="notice small">
        행사마다 다르게 하고 싶으면 그 경조사에서 따로 정할 수 있어요. 내 경조사는 행사 화면의 '이 행사 알림', 지인 경조사는 목록의 '알림' 버튼에서요. 따로 정하지 않으면 위 기본값을 따라요.
      </p>

      {saved && (
        <p className="toast" role="status">
          {saved}
        </p>
      )}
    </main>
  );
}
