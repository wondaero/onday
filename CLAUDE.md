# 온데이 (Onday) — 작업 규칙

온데이: 마음을 기억하다. 경조사 장부 · 모바일 청첩장 서비스.
pnpm 모노레포 (`apps/web` React + Vite PWA · Cloudflare Worker `apps/web/worker`, `packages/shared`, `supabase/migrations`).

## 세션을 시작하면 (어떤 AI든)

1. **`docs/handoff.md`를 먼저 읽는다** (지금 상태·정해진 제품 결정·남은 일).
2. 사용자가 구체적인 요청 없이 "이어서 해줘", "다음 거", "진행해줘"처럼 말하면, `docs/handoff.md` 맨 위 **'다음 할 일'** 목록에서
   위에서부터 **할 수 있는 첫 항목**을 골라 의견을 짧게 밝히고 진행한다.
   사용자 답이나 사용자만 할 수 있는 일(대시보드 작업, 디자인 확인 등)이 필요한 항목은 건너뛰고, 답에서 그 항목을 한 줄로 다시 알린다.
3. 항목을 끝내면 같은 커밋에서 `docs/handoff.md`를 고친다: '다음 할 일'에서 지우고 '최근 커밋'에 한 줄 남긴다.
   새로 생긴 할 일·정해진 결정도 그 문서에 적는다. 이 문서가 늘 최신이어야 다음 AI가 이어받는다.

## 요청을 받으면: 의견 먼저, 그다음 진행

사용자가 기능·변경을 요청하면 **작업 전에 전문가 의견을 짧게 남기고 진행한다.**
**의견은 코드를 읽거나 고치기 전, 첫 답에 먼저 쓴다. 다 만든 뒤 보고에 섞지 않는다.** 확인이 필요하면 "확인해 보고 다시 말하겠다"고 먼저 밝힌다.

1. **의견**: 요청이 맞는지, 근거와 함께. 동의하면 분명히 동의하고, 아니면 왜 아닌지 말한다.
2. **리스크**: 발생 가능성 × 영향 크기. 개인정보·법·돈 관련은 빠뜨리지 않는다.
   **성능·자원 비용**도 같이 본다: 요청 수·불러오는 양(행·열), DB 쿼리·인덱스, 번들 크기,
   Supabase·Cloudflare 무료 한도 대비 사용량. 사용자 수가 늘 때 어디가 먼저 막히는지 말한다.
3. **진행**: 요청대로 만든다. 더 나은 방법은 제안하되 임의로 바꾸지 않는다.
   되돌리기 어려운 문제(개인정보 노출, 데이터 손실 등)가 있을 때만 먼저 묻는다.

답은 한국어로, 결론부터. 사실·추정·의견을 구분하고, 확인하지 못한 것은 확인하지 못했다고 밝힌다.
외부 서비스 사양(Supabase, 카카오 등)은 공식 문서로 확인하고 추측하지 않는다. 확인 못 한 항목은 `docs/verification.md`에 남긴다.

## 배포 흐름

- 작업 브랜치에 커밋 → 같은 커밋을 `main`에도 push (main 병합 승인됨).
- push 후 GitHub Pages 워크플로가 끝날 때까지 기다린다: `gh api repos/wondaero/onday/actions/runs?per_page=1`.
- 미리보기: https://wondaero.github.io/onday/ 는 실제 서비스 주소로 Supabase 스테이징(`onday-staging`, 서울)에 연결돼 있다(카카오 로그인 설정 전). 예시는 **/dev 아래**(https://wondaero.github.io/onday/dev)에서만 돈다 (`src/lib/mode.ts`, `VITE_SHOW_DEV`).
- 마이그레이션은 로컬 테스트 통과 후 스테이징에도 적용한다(관리 API, 기록은 `supabase_migrations.schema_migrations`).
- **목록은 한 번에 다 받지 않는다**: Supabase는 한 요청에 최대 1000행이고 넘으면 조용히 잘린다. 화면 목록은 나눠 받기(`usePaged`)나 서버 요약, '전부'가 꼭 필요하면 `fetchAllPages`로 1000건씩.
- **작업을 마치면 답 맨 끝에 바뀐 화면으로 바로 가는 미리보기 링크를 준다** (예: https://wondaero.github.io/onday/dev/host/events). 여러 화면이면 화면마다 하나씩.

## 검증

- 타입: `pnpm -r typecheck` (web은 `tsc -b`). 주의: `apps/web`에서 `tsc -p .`는 tsconfig.json이 files: [] 라 아무것도 검사하지 않는다
- 단위 테스트: `pnpm -r test`
- DB/RLS: 일반 Postgres 16에서 `PGHOST=/tmp PGPORT=5499 PGUSER=postgres ./supabase/tests/run.sh`
  (auth·storage는 `supabase/tests/supabase_stub.sql`이 흉내 냄). 마이그레이션을 바꾸면 `rls_smoke.sql`에 테스트를 추가한다.
- 화면: `vite build` → `vite preview --port 4317` → Playwright로 390px 폭 스크린샷 확인 (글자 크게 모드도 필요하면 확인).

## 지켜야 할 원칙

- **개인정보**: 행사 전체 합계는 만들지 않는다. 측(계좌)별 금액은 그 측 관리자만 본다.
  전화번호로 서로 찾기는 양쪽 모두 켰을 때만, 요청에는 이름만. 하객 '나만 보는 메모'는 주최 측이 어떤 경로로도 읽지 못한다.
- **같은 사람 판단**: 프로그램은 번호(또는 가입자)로만 정한다. 번호가 다르면 이름이 같아도 다른 사람.
  번호가 같은데 이름이 다르면 자동으로 합치지 않는다: 직접 적을 때는 저장할 때 묻고, 엑셀·하객 신고 등은 따로 두고 '같은 번호 확인'(`contacts.same_phone_as`)으로 사용자가 정한다.
  합칠 때는 늘 확인 단계에서 남길 이름·합치는 이유(메모)를 받고 `contact_merges`에 남긴다(본인만 봄).
  번호 없는 동명이인은 묶지 않는다(사용자가 고르거나 합치기). 엑셀 올리기는 파일 안 같은 줄을 지우지 않고, 이미 있는 기록과 개수로 비교해 같은 파일 재업로드만 막는다.
- **DB**: 모든 테이블 RLS, 정책의 `auth.uid()`는 `(select auth.uid())`로 감싼다. SECURITY DEFINER 함수는 `set search_path = ''`. 새 함수는 `revoke execute ... from public, anon` 후 필요한 역할에만 grant (Supabase는 새 함수에 anon 실행 권한을 자동으로 준다. 공개 페이지용 함수만 anon). 하객 쓰기는 Worker(service_role) 경유.
- **장부**: 주최 측 '받음'은 대조 확인 후 반영. 하객 '냄'은 확인을 기다리지 않고 바로 남긴다.
- **디자인**: 색·글자·간격은 `apps/web/src/styles/tokens.css`의 토큰만 쓴다. 브랜드: 딥 포레스트 `#183E32` + 한지 바탕 `#FAF7F0` + 먹색 글자 (`design-proposals/forest-hanji.html` 기준, 한지는 한 단계 연하게).
  제목·로고("마음을 기억하다", "온데이")만 고운바탕 Bold 부분 폰트(`--font-title`). 문구를 바꾸면 폰트를 다시 만든다 (`docs/fonts.md`).
  주 사용자 20~50대(신랑·신부 본인 + 혼주·상주 세대) → 기본 글자 16px, 터치 영역 48px 이상(일반 앱 수준). 노안·부모 세대는 메뉴의 '글자 크게'(18px·52px, `html[data-text='large']`). 크기는 토큰으로만 정해 두 모드가 같이 바뀌게 한다.
  용어: 내가 치르는 일 = '내 경조사', 남의 일 = '지인 경조사'(다녀온 뒤 늦게 적어도 된다. 지난 일인지 앞으로인지는 날짜로 정해지므로 따로 나누지 않는다). 주 버튼만 꽉 찬 색, 보조는 옅은 바탕.
  떠오르는 창·사진 보기는 `components/Sheet.tsx`(Sheet · CloseButton · useBackToClose)로: ✕ · 바깥 누르기 · 휴대폰 뒤로 가기 · Esc로 닫힌다.
  조의 모드는 회색 톤만(브랜드·포인트 색·이모지 금지). 카카오 노랑·네이버 초록·당근 주황은 브랜드 색으로 쓰지 않는다.
- 커밋 메시지·코드에 모델 이름을 적지 않는다.
