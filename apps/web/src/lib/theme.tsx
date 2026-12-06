import { useEffect } from 'react';
import { TERMS, type EventMode, type Terms } from '@onday/shared';

/**
 * 화면 단위로 분위기 모드를 적용한다. <html data-mode>를 바꾸면 tokens.css의 변수가 통째로 바뀐다.
 * 화면을 벗어나면 기본(축하)으로 되돌린다.
 */
export function useEventMode(mode: EventMode | undefined): Terms {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = mode ?? 'celebration';
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', mode === 'condolence' ? '#3D3D3D' : '#183E32');
    return () => {
      root.dataset.mode = 'celebration';
      meta?.setAttribute('content', '#183E32');
    };
  }, [mode]);
  return TERMS[mode ?? 'celebration'];
}
