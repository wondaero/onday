import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages 미리보기는 /onday/ 아래에 올라간다. Cloudflare 배포는 '/' (기본값)
const base = process.env.VITE_BASE ?? '/';
// 링크 미리보기(카톡·인스타 DM·문자)용 절대 주소. 없으면 이미지 태그만 뺀다 (크롤러는 상대 주소를 못 읽는다)
const siteOrigin = process.env.VITE_SITE_ORIGIN?.replace(/\/$/, '');

/**
 * 공통 링크 미리보기 (Open Graph). 모든 링크가 같은 문구·이미지를 쓴다.
 * 하객 링크는 부고일 수 있어 문구·이미지 모두 축하 표현 없이 회색으로 (public/og.png).
 * 행사별 제목·사진은 Worker가 /e/ 응답에 넣는 방식으로 나중에 (docs/handoff.md).
 */
function ogTags(): Plugin {
  const title = '온데이';
  const description = '행사 안내를 보고 계좌를 확인해 마음을 전할 수 있어요.';
  return {
    name: 'onday-og',
    transformIndexHtml() {
      const tags: HtmlTagDescriptor[] = [
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:site_name', content: title }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:title', content: title }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:description', content: description }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:locale', content: 'ko_KR' }, injectTo: 'head' },
      ];
      if (siteOrigin)
        tags.push(
          { tag: 'meta', attrs: { property: 'og:image', content: `${siteOrigin}${base}og.png` }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:height', content: '630' }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' },
        );
      return tags;
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    react(),
    ogTags(),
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
        globIgnores: ['**/PretendardVariable*.woff2', 'og.png'], // og.png는 링크 미리보기 크롤러용이라 앱에 저장하지 않는다
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173 },
});
