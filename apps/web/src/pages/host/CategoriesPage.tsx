import { useState, type FormEvent } from 'react';
import type { Category } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { useQuery } from '../../lib/useQuery';
import { CATEGORY_MAX, cleanName, createCategory, deleteCategory, fetchCategories, mergeCategories, renameCategory } from '../../lib/categories';
import { Sheet } from '../../components/Sheet';

/**
 * 메뉴 > 내 카테고리: '기타' 경조사를 묶는 이름 관리.
 * - 이름 바꾸기: 이어진 기록의 이름도 같이 바뀐다
 * - 합치기: 'ㅇㅇ 생일'과 '생일'처럼 따로 생긴 것을 하나로 (없어지는 쪽 기록이 남기는 쪽으로 옮겨진다)
 * - 지우기: 기록은 그대로 남고 카테고리 연결만 끊긴다
 */
export function CategoriesPage() {
  const { session } = useAuth();
  const { data, error: loadError, loading, reload } = useQuery(fetchCategories, []);
  const list = data ?? [];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Category | null>(null);

  async function add(ev: FormEvent) {
    ev.preventDefault();
    const name = cleanName(text);
    if (!name) return setError('카테고리 이름을 적어 주세요.');
    if (list.some((c) => c.name === name)) return setError(`'${name}'은(는) 이미 있어요.`);
    setBusy(true);
    setError(null);
    try {
      await createCategory(name, session?.user.id ?? null);
      setText('');
      await reload();
    } catch (e) {
      setError((e as Error).message === 'storage_full' ? '이 기기의 저장 공간이 부족해요.' : '만들지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <h1>내 카테고리</h1>
      <p className="muted">
        지인 경조사 종류에서 <b>기타</b>를 고를 때 쓰는 이름이에요. 같은 카테고리끼리 모아 볼 수 있어요.
      </p>

      <form className="card" onSubmit={add} noValidate>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>새 카테고리</span>
          <div className="row" style={{ gap: 'var(--space-2)' }}>
            <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 생일, 집들이, 승진" maxLength={CATEGORY_MAX} style={{ flex: 1 }} />
            <button className="btn btn-primary" disabled={busy}>
              추가
            </button>
          </div>
        </label>
        {error && <p className="small" style={{ color: 'var(--danger)', margin: 'var(--space-2) 0 0' }}>{error}</p>}
      </form>

      {!!loadError && <p style={{ color: 'var(--danger)' }}>불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>}
      {!loading && !loadError && list.length === 0 && <p className="muted">아직 카테고리가 없어요.</p>}
      {list.length > 0 && (
        <ul className="link-list">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" className="plain row-link" onClick={() => setOpen(c)}>
                <span>
                  {c.name}
                  <small>이름 바꾸기 · 합치기 · 지우기</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <CategorySheet
          cat={open}
          others={list.filter((c) => c.id !== open.id)}
          onClose={() => setOpen(null)}
          onDone={async () => {
            setOpen(null);
            await reload();
          }}
        />
      )}
    </main>
  );
}

function CategorySheet({ cat, others, onClose, onDone }: { cat: Category; others: Category[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(cat.name);
  const [mergeInto, setMergeInto] = useState<Category | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>, dupMsg?: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError((e as Error).message === 'duplicate' && dupMsg ? dupMsg : '하지 못했어요. 잠시 뒤 다시 해 주세요.');
      setBusy(false);
    }
  }

  return (
    <Sheet title={cat.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const n = cleanName(name);
          if (!n) return setError('이름을 적어 주세요.');
          if (n === cat.name) return onClose();
          run(() => renameCategory(cat.id, n), `'${n}'은(는) 이미 있어요. 하나로 모으려면 아래 [합치기]를 써 주세요.`);
        }}
        noValidate
      >
        <label className="field">
          <span>이름 바꾸기</span>
          <div className="row" style={{ gap: 'var(--space-2)' }}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={CATEGORY_MAX} style={{ flex: 1 }} />
            <button className="btn btn-primary" disabled={busy}>
              저장
            </button>
          </div>
          <small className="muted">이 카테고리로 적은 기록의 이름도 같이 바뀌어요.</small>
        </label>
      </form>

      {others.length > 0 && (
        <div className="field">
          <span style={{ display: 'block', fontWeight: 'var(--weight-strong)', marginBottom: 'var(--space-2)' }}>다른 카테고리와 합치기</span>
          <div className="chips">
            {others.map((o) => (
              <button key={o.id} type="button" className="chip chip-sm" aria-pressed={mergeInto?.id === o.id} onClick={() => setMergeInto(o)}>
                {o.name}
              </button>
            ))}
          </div>
          {mergeInto && (
            <div className="card" style={{ marginTop: 'var(--space-3)' }}>
              <p style={{ marginTop: 0 }}>
                <b>{cat.name}</b>의 기록을 모두 <b>{mergeInto.name}</b>(으)로 옮기고 '{cat.name}'은(는) 없어져요.
              </p>
              <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => mergeCategories(mergeInto.id, cat.id))}>
                {mergeInto.name}(으)로 합치기
              </button>
            </div>
          )}
        </div>
      )}

      <div className="field">
        {!confirmDelete ? (
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setConfirmDelete(true)}>
            카테고리 지우기
          </button>
        ) : (
          <div className="card">
            <p style={{ marginTop: 0 }}>
              '{cat.name}' 카테고리를 지울까요? 기록은 지워지지 않고 이름 글자도 남아요. 다만 카테고리로 모아 보기에서는 빠져요.
            </p>
            <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={() => run(() => deleteCategory(cat.id))}>
              지우기
            </button>
          </div>
        )}
      </div>
      {error && <p className="small" style={{ color: 'var(--danger)' }}>{error}</p>}
    </Sheet>
  );
}
