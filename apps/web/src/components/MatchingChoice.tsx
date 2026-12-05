import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { requireSupabase, supabase } from '../lib/supabase';

/**
 * "번호로 서로 찾기" 켜기/끄기 (양쪽 모두 켰을 때만 연결 요청이 생긴다).
 * 처음 한 번은 반드시 고르게 하고(미리 체크해 두지 않음), 나중에 바꿀 수 있다.
 */
export function MatchingChoice({ onDone, compact = false }: { onDone?: (on: boolean) => void; compact?: boolean }) {
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [demoOn, setDemoOn] = useState<boolean | null>(null);
  const current = supabase ? (profile?.phone_matching ?? null) : demoOn;

  async function choose(on: boolean) {
    if (on && !name.trim()) return alert('상대에게 보일 이름을 적어 주세요.');
    setBusy(true);
    if (supabase) {
      const { error } = await requireSupabase().rpc('set_phone_matching', { p_on: on, p_name: name.trim() || null });
      if (error) {
        setBusy(false);
        return alert('저장하지 못했습니다. 다시 시도해 주세요.');
      }
      await refreshProfile();
    } else setDemoOn(on);
    setBusy(false);
    onDone?.(on);
  }

  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>전화번호로 아는 분과 서로 찾기</h2>
      {!compact && (
        <p className="small" style={{ margin: 0 }}>
          켜면 <b>내 번호를 장부에 적어 둔 분</b>과 <b>내가 번호를 적어 둔 분</b> 중 온데이 회원과 "이어질까요?" 요청을 주고받아요. 요청에는 이름만 보이고, 금액·행사는 보이지 않아요.
        </p>
      )}
      <ul className="small" style={{ margin: 0, paddingLeft: '1.25rem' }}>
        <li>
          <b>상대도 켰을 때만</b> 요청이 생겨요. 한쪽이라도 끄면 <b>서로 가입했는지 알 수 없어요.</b>
        </li>
        <li>요청을 받아도 사람마다 "이어지기 / 모르는 분"을 고를 수 있어요.</li>
        <li>언제든 끌 수 있어요. 끄면 대기 중인 요청은 지워져요.</li>
      </ul>
      <label className="field" style={{ margin: 0 }}>
        <span>상대에게 보일 내 이름</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김민수" maxLength={20} />
      </label>
      {current !== null && <p className="small muted" style={{ margin: 0 }}>지금: {current ? '켜짐' : '꺼짐'}</p>}
      <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <button type="button" className={current === true ? 'btn btn-primary' : 'btn'} style={{ flex: 1 }} disabled={busy} onClick={() => void choose(true)}>
          켜기
        </button>
        <button type="button" className={current === false ? 'btn btn-primary' : 'btn'} style={{ flex: 1 }} disabled={busy} onClick={() => void choose(false)}>
          끄기
        </button>
      </div>
    </section>
  );
}
