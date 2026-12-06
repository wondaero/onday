import { useState } from 'react';

/** '+ 직접 입력' (실제 관계 이름과 겹치지 않는 값) */
const NEW_GROUP = '__new__';

/**
 * 관계(그룹) 고르기: 관계 없음 / 지금까지 쓴 관계 / + 직접 입력.
 * 직접 입력을 고르면 입력칸이 열린다. 지인 탭과 지인 경조사 적기에서 같이 쓴다.
 */
export function GroupSelect({ value, onChange, groups, label = '관계 (선택)' }: { value: string; onChange: (v: string) => void; groups: string[]; label?: string }) {
  // 목록에 없는 값(예: 고른 지인의 관계가 아직 목록에 없음)이면 입력칸으로
  const [typing, setTyping] = useState(() => !!value && !groups.includes(value));
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <select
          className="input"
          value={typing ? NEW_GROUP : value}
          onChange={(e) => {
            if (e.target.value === NEW_GROUP) return (setTyping(true), onChange(''));
            setTyping(false);
            onChange(e.target.value);
          }}
        >
          <option value="">관계 없음</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
          <option value={NEW_GROUP}>+ 직접 입력</option>
        </select>
      </label>
      {typing && (
        <label className="field">
          <span>새 관계 이름</span>
          <input className="input" value={value} onChange={(e) => onChange(e.target.value)} maxLength={20} placeholder="예: 회사, 대학 동기, 교회" autoComplete="off" autoFocus />
        </label>
      )}
    </>
  );
}
