// 의존성 없이 PNG 아이콘을 만든다 (브랜드 임시 아이콘: 숲 초록 바탕 + 세이지 고리 + 코랄 점).
// 정식 로고가 나오면 public/icons/*.png를 교체하고 이 스크립트는 지운다.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const [G, S, C] = ['#2F5D50', '#E8EFEA', '#E8896B'].map(hex);

function png(size, { rounded, scale = 1 }) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const c = size / 2, rr = size * 0.22;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const px = x + 0.5, py = y + 0.5;
      let col = G, a = 255;
      if (rounded) {
        const dx = Math.max(rr - px, px - (size - rr), 0), dy = Math.max(rr - py, py - (size - rr), 0);
        if (Math.hypot(dx, dy) > rr) a = 0;
      }
      const d = Math.hypot(px - c, py - c) / size / scale;
      if (Math.abs(d - 0.273) < 0.043) col = S;
      if (d < 0.086) col = C;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = col[0]; raw[o + 1] = col[1]; raw[o + 2] = col[2]; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = new URL('../public/icons/', import.meta.url);
writeFileSync(new URL('icon-192.png', out), png(192, { rounded: true }));
writeFileSync(new URL('icon-512.png', out), png(512, { rounded: true }));
writeFileSync(new URL('icon-512-maskable.png', out), png(512, { rounded: false, scale: 1.25 })); // safe zone 80%
writeFileSync(new URL('apple-touch-icon.png', out), png(180, { rounded: false }));
