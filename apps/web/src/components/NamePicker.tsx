import { useId, useState } from 'react';
import { describeHistoryForOwner } from '@onday/shared';
import type { Counterpart } from '../lib/counterparts';

/**
 * 이름 입력 + 장부에 있는 사람 고르기.
 * 같은 사람이 "김민수" / "김민수 과장"처럼 여러 줄로 갈라지지 않게, 이미 아는 사람은 목록에서 고르게 한다.
 * 고르면 이름·관계·전화번호·가입자 연결을 그대로 이어받는다.
 */
export function NamePicker({
  name,
  picked,
  counterparts,
  onName,
  onPick,
  label = '누구에게',
}: {
  /** 받은 기록이면 '누구에게서' */
  label?: string;
  name: string;
  picked: Counterpart | null;
  counterparts: Counterpart[];
  onName: (v: string) => void;
  onPick: (c: Counterpart | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const q = name.trim();
  const matches = q && !picked ? counterparts.filter((c) => c.name.includes(q)).slice(0, 6) : [];

  if (picked) {
    return (
      <div className="field">
        <span>{label}</span>
        <div className="card" style={{ margin: 0, padding: 'var(--space-3)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div style={{ flex: 1 }}>
            <b>{picked.name}</b> {picked.group && <span className="badge">{picked.group}</span>}
            <div className="small muted">지인 목록에 있는 분 · 기록 {picked.entries.length}건</div>
          </div>
          <button type="button" className="btn btn-ghost small" onClick={() => onPick(null)}>
            다른 사람
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="field">
      <label htmlFor={`${listId}-in`} style={{ display: 'block', fontWeight: 700, marginBottom: 'var(--space-2)' }}>
        {label}
      </label>
      <input
        id={`${listId}-in`}
        className="input"
        value={name}
        autoComplete="off"
        placeholder="예: 홍길동"
        aria-controls={listId}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onName(e.target.value);
          setOpen(true);
        }}
      />
      {open && matches.length > 0 && (
        <ul id={listId} className="list" role="listbox" aria-label="지인 목록" style={{ marginTop: 'var(--space-2)' }}>
          {matches.map((c) => {
            const last = c.lastGiven ?? c.lastReceived;
            return (
              <li key={c.key} role="option" aria-selected={false} style={{ padding: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  style={{ justifyContent: 'flex-start', textAlign: 'left', minHeight: 'var(--touch-min, 48px)' }}
                  onClick={() => {
                    onPick(c);
                    setOpen(false);
                  }}
                >
                  <span>
                    <b>{c.name}</b> {c.group && <span className="badge">{c.group}</span>}
                    {last && <span className="small muted" style={{ display: 'block' }}>{describeHistoryForOwner(last)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {matches.length > 0 && <small className="muted">지인 목록에 있는 분이면 위에서 골라 주세요. 같은 분의 기록이 한곳에 모여요.</small>}
    </div>
  );
}

/** 고르지 않고 입력한 이름이 장부의 다른 사람과 같으면 관계를 적어 구분해야 한다 */
export function sameNameCount(name: string, counterparts: Counterpart[]): number {
  const n = name.trim();
  return n ? counterparts.filter((c) => c.name.trim() === n).length : 0;
}
