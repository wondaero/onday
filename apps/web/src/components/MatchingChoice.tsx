import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { requireServer as requireSupabase, serverClient as supabase } from '../lib/supabase';

export type LinkScope = 'none' | 'all' | 'pick';

const OPTIONS: Array<[LinkScope, string, string]> = [
  ['pick', '골라서 연동', '알려 드리는 분 중에 사람마다 "연동 / 연동 안 함"을 골라요.'],
  ['all', '모두 연동', '내 번호를 적어 둔 분, 내가 번호를 적어 둔 분과 묻지 않고 바로 연동해요.'],
  ['none', '알리지 않음', '아무에게도 가입을 알리지 않아요. 서로 가입했는지 알 수 없어요.'],
];

/** 지금 정한 범위 (예전 켜기/끄기만 있던 회원은 켜짐 = 골라서) */
export function currentScope(p: { link_scope?: LinkScope | null; phone_matching: boolean | null } | null | undefined): LinkScope | null {
  if (!p) return null;
  if (p.link_scope) return p.link_scope;
  return p.phone_matching == null ? null : p.phone_matching ? 'pick' : 'none';
}

/**
 * 번호로 아는 분과 연동하기: 알리지 않음 / 모두 / 골라서 (미리 골라 두지 않음).
 * 연동은 두 사람 다 '알리지 않음'이 아닐 때만, 두 사람 사이 한 번 (한쪽이 정하면 양쪽 장부가 같이 이어진다).
 * 받은 기록(내 경조사 하객 명단)에 적은 번호로는 요청이 가지 않는다.
 */
export function MatchingChoice({ onDone, compact = false }: { onDone?: (scope: LinkScope) => void; compact?: boolean }) {
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<LinkScope | null>(null);
  const current = supabase ? currentScope(profile) : demo;
  const [pick, setPick] = useState<LinkScope | null>(current);

  async function save() {
    if (!pick) return;
    if (pick !== 'none' && !name.trim()) return alert('상대에게 보일 이름을 적어 주세요.');
    setBusy(true);
    if (supabase) {
      const { error } = await requireSupabase().rpc('set_link_scope', { p_scope: pick, p_name: name.trim() || null });
      if (error) {
        setBusy(false);
        return alert('저장하지 못했습니다. 다시 시도해 주세요.');
      }
      await refreshProfile();
    } else setDemo(pick);
    setBusy(false);
    onDone?.(pick);
  }

  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>가입을 아는 분께 알릴까요?</h2>
      {!compact && (
        <p className="small" style={{ margin: 0 }}>
          연동한 분과는 서로의 경조사 알림을 앱에서 받고, 그분 행사에 마음을 전하면 양쪽 기록에 함께 남아요. 요청에는 <b>이름만</b> 보이고, 금액·행사는 보이지 않아요.
        </p>
      )}
      <div className="stack" role="radiogroup" aria-label="연동 범위" style={{ gap: 'var(--space-2)' }}>
        {OPTIONS.map(([v, label, desc]) => (
          <label key={v} className="check-row scope-option" style={{ alignItems: 'flex-start' }}>
            <input type="radio" name="link-scope" checked={pick === v} onChange={() => setPick(v)} />
            <span>
              <b>{label}</b>
              <br />
              <span className="small muted">{desc}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        상대도 알리지 않음이 아닐 때만 연동돼요. 한 번 연동하면 양쪽이 함께 이어지고, 어느 쪽이든 언제든 끊을 수 있어요.
      </p>
      {pick !== 'none' && (
        <label className="field" style={{ margin: 0 }}>
          <span>상대에게 보일 내 이름</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김민수" maxLength={20} />
        </label>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={busy || !pick || pick === current} onClick={() => void save()}>
        {busy ? '저장 중…' : current && pick === current ? '저장됨' : '정하기'}
      </button>
    </section>
  );
}
