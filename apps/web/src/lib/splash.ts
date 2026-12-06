/**
 * index.html의 스플래시를 걷는다.
 * 첫 화면에 쓰인 글자의 글꼴이 준비되면 바로, 늦어도 MAX_MS 뒤에는 걷는다 (느린 망에서 화면을 오래 막지 않게).
 */
const MAX_MS = 1500;

export function hideSplashWhenReady() {
  const el = document.getElementById('splash');
  if (!el) return;
  let done = false;
  const hide = () => {
    if (done) return;
    done = true;
    el.classList.add('splash-out');
    window.setTimeout(() => el.remove(), 300);
  };
  window.setTimeout(hide, MAX_MS);
  if (!('fonts' in document)) return hide();

  // 첫 렌더가 화면에 붙은 뒤, 그 화면 글자에 필요한 글꼴 묶음만 기다린다
  requestAnimationFrame(() => {
    const text = (document.getElementById('root')?.innerText ?? '').slice(0, 400) || '온데이';
    Promise.all([
      document.fonts.load('400 18px "Pretendard Variable"', text),
      document.fonts.load('700 18px "Pretendard Variable"', text),
    ])
      .then(() => document.fonts.ready)
      .then(hide, hide);
  });
}
