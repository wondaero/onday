import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages 미리보기는 /onday/ 아래에 올라간다. Cloudflare 배포는 '/' (기본값)
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      // 푸시 수신 핸들러가 필요해서 직접 작성한 서비스 워커(src/sw.ts)에 precache 목록만 주입한다.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false, // src/pwa.ts에서 직접 등록
      manifest: {
        name: '온데이: 마음을 기억하다',
        short_name: '온데이',
        description: '경조사 장부 · 모바일 청첩장',
        lang: 'ko',
        start_url: `${base}host`,
        scope: base,
        display: 'standalone',
        background_color: '#FAF7F0',
        theme_color: '#183E32',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Pretendard 글자 묶음(92개, 약 3MB)은 설치 때 다 받지 않는다. 쓰는 묶음만 sw.ts에서 처음 받을 때 저장
        globIgnores: ['**/PretendardVariable*.woff2'],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173 },
});
