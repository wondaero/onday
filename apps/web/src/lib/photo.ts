import { serverClient as supabase } from './supabase';

export const PHOTO_BUCKET = 'event-photos';

/**
 * 올리기 전에 브라우저에서 줄인다: 긴 변 1600px, JPEG 0.85.
 * - 휴대폰 원본(5~10MB)을 그대로 올리지 않는다 (무료 플랜 저장 공간 1GB).
 * - 다시 그려서 저장하므로 촬영 위치(GPS) 같은 EXIF 정보가 빠진다.
 * - imageOrientation 'from-image'로 세로 사진이 눕지 않게 한다.
 */
export async function shrinkImage(file: File, maxSide = 1600, quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('이미지를 변환하지 못했습니다.');
  return blob;
}

/** 저장 경로 → 보여 줄 주소. 예시 데이터(demo/...)는 앱에 들어 있는 파일 */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith('demo/')) return import.meta.env.BASE_URL + path;
  return supabase ? supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl : null;
}
