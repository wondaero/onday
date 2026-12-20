import { useEffect, useState } from 'react';
import type { Category } from '@onday/shared';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/useQuery';
import { CATEGORY_MAX, CATEGORY_SUGGEST, cleanName, createCategory, fetchCategories } from '../lib/categories';

/**
 * '기타'를 고르면 나오는 내 카테고리 칩 (생일·집들이 …).
 * 손으로 적은 이름이 'ㅇㅇ의 생일', 'birthday'처럼 따로 쌓이지 않게, 칩에서 고르고 없으면 [+ 새 카테고리]로 만든다.
 * 누구의 일인지는 이름 칸에 적는다 (카테고리에는 종류만).
 * value: 고른 카테고리 id. 예전 기록처럼 id 없이 이름만 있으면 이름(valueName)으로 맞춘다.
 */
export function CategoryPicker({
  value,
  valueName,
  onChange,
}: {
  value: string | null;
  valueName?: string;
  onChange: (c: Category | null) => void;
}) {
  const { session } = useAuth();
  const { data: cats, reload } = useQuery(fetchCategories, []);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = cats ?? [];
  const selected = list.find((c) => c.id === value) ?? (valueName ? list.find((c) => c.name === valueName.trim()) : undefined);

  // 예전 기록처럼 이름만 맞는 경우: 저장할 때 카테고리도 이어지게 id를 알려 준다
  useEffect(() => {
    if (!value && selected) onChange(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, selected?.id]);

  async function add(raw: string) {
    const name = cleanName(raw);
    if (!name) return setError('카테고리 이름을 적어 주세요.');
    setBusy(true);
    setError(null);
    try {
      const c = await createCategory(name, session?.user.id ?? null);
      await reload();
      onChange(c);
      setAdding(false);
      setText('');
    } catch {
      setError('만들지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  // 아직 하나도 없으면 자주 쓰는 이름을 권한다 (누르면 만든다)
  const suggest = list.length === 0 ? CATEGORY_SUGGEST : [];
  return (
    <div className="category-picker">
      <div className="chips" role="group" aria-label="카테고리">
        {list.map((c) => (
          <button key={c.id} type="button" className="chip chip-sm" aria-pressed={selected?.id === c.id} onClick={() => onChange(selected?.id === c.id ? null : c)}>
            {c.name}
          </button>
        ))}
        {suggest.map((n) => (
          <button key={n} type="button" className="chip chip-sm chip-suggest" disabled={busy} onClick={() => void add(n)}>
            + {n}
          </button>
        ))}
        {!adding && (
          <button type="button" className="chip chip-sm chip-suggest" onClick={() => setAdding(true)}>
            + 새 카테고리
          </button>
        )}
      </div>
      {!selected && valueName?.trim() && !adding && (
        <p className="small muted" style={{ margin: 'var(--space-2) 0 0' }}>
          지금 이름: {valueName.trim()} (카테고리로 고르면 같은 종류끼리 모여요)
        </p>
      )}
      {adding && (
        <div className="row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-2)' }}>
          <input
            className="input"
            aria-label="새 카테고리 이름"
            maxLength={CATEGORY_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add(text);
              }
            }}
            placeholder="예: 생일, 집들이, 승진"
            autoFocus
          />
          <button type="button" className="btn" disabled={busy} onClick={() => void add(text)}>
            추가
          </button>
        </div>
      )}
      {adding && <p className="small muted" style={{ margin: 'var(--space-2) 0 0' }}>누구의 일인지는 이름 칸에 적고, 여기에는 종류만 적어 주세요.</p>}
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', margin: 'var(--space-2) 0 0' }}>
          {error}
        </p>
      )}
      {/* 적던 내용을 잃지 않게 여기서 다른 화면으로 보내지 않는다 */}
      <p className="small muted" style={{ margin: 'var(--space-2) 0 0' }}>
        이름 바꾸기·합치기는 메뉴 › 내 카테고리에서 해요.
      </p>
    </div>
  );
}
