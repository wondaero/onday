import { useId, useState } from 'react';
import { describeHistoryForOwner } from '@onday/shared';
import type { PickedPerson } from '../lib/people';

/**
 * 이름 입력 + 지인 목록에서 고르기.
 * 같은 사람이 "김민수" / "김민수 과장"처럼 여러 줄로 갈라지지 않게, 이미 아는 사람은 목록에서 고르게 한다.
 * 고르면 이름·관계·전화번호·가입자 연결을 그대로 이어받는다.
 * matches: 서버에서 이름으로 찾은 지인 (장부 전체를 받지 않는다)
 */
export function NamePicker({
  name,
  picked,
  matches,
  onName,
  onPick,
  label = '누구에게',
}: {
  /** 받은 기록이면 '누구에게서' */
  label?: string;
  name: string;
  picked: PickedPerson | null;
  matches: PickedPerson[];
  onName: (v: string) => void;
  onPick: (c: PickedPerson | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const shown = name.trim() && !picked ? matches.slice(0, 6) : [];

  if (picked) {
    return (
      <div className="field">
        <span>{label}</span>
        <div className="card" style={{ margin: 0, padding: 'var(--space-3)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div style={{ flex: 1 }}>
            <b>{picked.name}</b> {picked.group && <span className="badge">{picked.group}</span>}
            <div className="small muted">지인 목록에 있는 분 · 기록 {picked.count}건</div>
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
      <label htmlFor={`${listId}-in`} style={{ display: 'block', fontWeight: 'var(--weight-strong)', marginBottom: 'var(--space-2)' }}>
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
      {open && shown.length > 0 && (
        <ul id={listId} className="list" role="listbox" aria-label="지인 목록" style={{ marginTop: 'var(--space-2)' }}>
          {shown.map((c) => (
            <li key={c.id} role="option" aria-selected={false} style={{ padding: 0 }}>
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
                  {c.last && <span className="small muted" style={{ display: 'block' }}>{describeHistoryForOwner(c.last)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 0 && <small className="muted">지인 목록에 있는 분이면 위에서 골라 주세요. 같은 분의 기록이 한곳에 모여요.</small>}
    </div>
  );
}
