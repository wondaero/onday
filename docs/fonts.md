# 글꼴

## 제목·로고: 고운바탕 Bold (부분 폰트)

- 파일: `apps/web/src/assets/fonts/GowunBatang-Bold-sub.woff2` (약 13KB)
- 쓰는 곳: 메인 제목 "마음을 기억하다", 로고 글자 "온데이" (`--font-title`, `.wordmark`, `.topbar .brand`, `.hero-brand`)
- 담긴 글자: '마음을 기억하다온데이'와 그 주변 음절 일부만. **다른 글자는 대체 글꼴(바탕/명조)로 나오므로 제목·로고 문구를 바꾸면 다시 만든다.**
- 라이선스: SIL Open Font License 1.1 (© 2021 The Gowun Batang Project Authors). 상업적 사용·웹 임베딩 허용, 폰트 파일 단독 판매 금지.
  원본: https://github.com/yangheeryu/Gowun-Batang · 라이선스 전문: `apps/web/public/licenses/GowunBatang-OFL.txt` (배포 시 /licenses/ 로 함께 제공)

### 다시 만들기

```sh
T=$(python3 -c "import urllib.parse;print(urllib.parse.quote('마음을 기억하다온데이'))")
curl -s "https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@700&text=$T" \
  -A "Mozilla/5.0 Chrome/120" | grep -o 'https://[^)]*' | head -1 | xargs curl -s -o GowunBatang-Bold-sub.woff2
```

실행 중에 Google 서버에서 받아 오지 않는다 (하객 IP가 제3자에게 가지 않게, 직접 제공).

## 본문: Pretendard Variable (다이내믹 서브셋)

- npm `pretendard` 패키지의 `dist/web/variable/pretendardvariable-dynamic-subset.css`를 `src/main.tsx`에서 불러온다. 빌드하면 글자 묶음 92개(합계 약 3MB)가 `dist/assets`에 들어가고, 브라우저는 화면에 나온 글자의 묶음만 받는다.
- 서비스 워커 설치 때 미리 받지 않는다 (`vite.config.ts` globIgnores). 처음 받은 묶음만 `onday-fonts-v1` 캐시에 저장 (`src/sw.ts`).
- 라이선스: SIL OFL 1.1 (© 2021 Kil Hyung-jin, Reserved Font Name Pretendard). 전문: `apps/web/public/licenses/Pretendard-OFL.txt`
- 이 글꼴도 직접 제공한다. 외부 CDN을 쓰지 않는다.
