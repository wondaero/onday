import QRCode from 'qrcode';

/** 인쇄용 QR: 1024px, 오류 정정 M, 여백 4모듈 (QR 표준 권장 quiet zone) */
const QR_OPTS = { width: 1024, margin: 4, errorCorrectionLevel: 'M' } as const;

export const qrDataUrl = (url: string) => QRCode.toDataURL(url, QR_OPTS);

function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}

/** QR만 (종이 청첩장 디자인에 넣을 때) */
export async function qrPng(url: string): Promise<Blob> {
  const c = document.createElement('canvas');
  await QRCode.toCanvas(c, url, QR_OPTS);
  return canvasToBlob(c);
}

/** 아래에 안내 문구를 넣은 QR (그대로 인쇄하거나 단체방에 올릴 때) */
export async function labeledQrPng(url: string, title: string, caption: string): Promise<Blob> {
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, url, QR_OPTS);
  const W = 1200;
  const H = 1500;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  g.drawImage(qr, (W - 1024) / 2, 40, 1024, 1024);
  const font = "'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  g.textAlign = 'center';
  g.fillStyle = '#1c1c1c';
  g.font = `700 64px ${font}`;
  fitText(g, caption, W / 2, 1160, W - 120);
  g.fillStyle = '#555555';
  g.font = `400 44px ${font}`;
  fitText(g, title, W / 2, 1250, W - 120);
  g.font = `400 36px ${font}`;
  fitText(g, '휴대폰 카메라로 찍으면 계좌가 보여요', W / 2, 1400, W - 120);
  return canvasToBlob(c);
}

/** 너무 길면 줄여서 한 줄에 맞춘다 */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number) {
  let t = text;
  while (g.measureText(t).width > max && t.length > 1) t = t.slice(0, -1);
  g.fillText(t === text ? t : `${t.slice(0, -1)}…`, x, y);
}

/**
 * PNG 저장. 휴대폰은 공유 시트(→ '이미지 저장'으로 사진첩)가 가장 확실하고,
 * 안 되면 일반 다운로드로 내려받는다. data: 링크 다운로드는 일부 모바일 브라우저에서 새 탭으로 열리기만 한다.
 */
export async function savePng(blob: Blob, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  const mobile = matchMedia('(pointer: coarse)').matches;
  if (mobile && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
      // 공유 실패 → 아래 다운로드로
    }
  }
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return 'downloaded';
}
