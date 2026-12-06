/** 글자 크기 설정: 'normal'(기본, 본문 16px) / 'large'(본문 18px, 누르는 영역 52px). 기기에 저장한다 */
export type TextSize = 'normal' | 'large';
const KEY = 'onday.textSize'; // index.html의 첫 화면 스크립트와 같은 키

export function getTextSize(): TextSize {
  try {
    return localStorage.getItem(KEY) === 'large' ? 'large' : 'normal';
  } catch {
    return 'normal';
  }
}

export function setTextSize(v: TextSize) {
  try {
    if (v === 'large') localStorage.setItem(KEY, 'large');
    else localStorage.removeItem(KEY);
  } catch {
    /* 저장 못 해도 이번 화면에는 적용 */
  }
  if (v === 'large') document.documentElement.setAttribute('data-text', 'large');
  else document.documentElement.removeAttribute('data-text');
}
