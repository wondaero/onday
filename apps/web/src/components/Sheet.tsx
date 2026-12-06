import { useEffect, useRef, type ReactNode } from 'react';

/**
 * 아래에서 올라오는 창 (공통).
 * 닫기: 오른쪽 위 ✕ · 바깥 누르기 · 휴대폰 뒤로 가기 · Esc
 * 뒤로 가기로 닫히도록 열 때 기록을 하나 쌓고, 다른 방법으로 닫히면 그 기록을 되돌린다.
 * 창 안에서 다른 화면으로 이동할 때는 navigate(..., { replace: true })로 쌓인 기록을 바꿔 쓴다.
 */
/** 휴대폰 뒤로 가기·Esc로 닫히게 (창·사진 보기 공통) */
export function useBackToClose(onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const id = Math.random().toString(36).slice(2);
    window.history.pushState({ ...window.history.state, ondaySheet: id }, '');
    const onPop = () => closeRef.current();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      if ((window.history.state as { ondaySheet?: string } | null)?.ondaySheet === id) window.history.back();
    };
  }, []);
}

/** 오른쪽 위 ✕ (공통) */
export function CloseButton({ onClose, tone }: { onClose: () => void; tone?: 'dark' }) {
  return (
    <button type="button" className={`close-btn${tone === 'dark' ? ' close-btn-dark' : ''}`} onClick={onClose} aria-label="닫기">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useBackToClose(onClose);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="sheet-title">{title}</h2>
          <CloseButton onClose={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}
