# 인수인계 메모 (2026-12-07 기준)

다른 AI·개발자가 이 문서와 `CLAUDE.md`만 읽고 바로 이어서 작업할 수 있게 정리했다.
**작업 규칙(의견 먼저, 배포 흐름, 검증, 디자인·개인정보 원칙)은 `CLAUDE.md`가 기준이다.** 여기에는 지금 상태, 정해진 제품 결정, 남은 일을 적는다.
확인하지 못한 외부 사양은 `docs/verification.md`에 있다.

## ▶ 다음 할 일 (위에서부터. 끝나면 지우고 4번 '최근 커밋'에 적는다)

2026-12-08 사용자와 정한 MVP 기준: **'MVP 출시 전 필수'를 끝내면 실제 사용자를 받는다.** 나머지는 출시 뒤.

**MVP 출시 전 필수**

| # | 할 일 | 누가 | 자세히 |
|---|---|---|---|
| 1 | 카카오 로그인은 **완료**(2026-12-09 휴대폰 시험 성공). 남은 것: [추가 기능 신청]으로 **전화번호·연령대 동의항목 권한** 신청. 절차·제출물은 `verification.md` 18. **처리방침 빈칸(4번)을 먼저 채워야 한다**(처리방침 URL 기준 심사). 승인돼도 Supabase가 번호를 넘기지 않아 `provider_token`으로 서버가 받아 오는 코드가 필요(AI, Worker 배포 뒤). 카톡 공유 버튼은 실제 공유 시험만 남음 | **사용자**(신청) + AI(신청 문구·코드) | 5-4-1 |
| 2 | Worker 배포: Cloudflare 계정에서 배포하고 비밀 키 넣기 (코드는 새 키 방식으로 고쳐 둠) | **사용자**(Cloudflare·키) + AI(안내) | 5-4-2 |
| 3 | 실제 흐름 점검: 행사 만들기 → 공유 → 하객 기록 → 대조 확인 (1·2 뒤) | AI, 마지막에 사용자가 휴대폰으로 | 5-4-4 |
| 4 | 개인정보처리방침 빈칸(운영자명·보호책임자·연락처·시행일) 채우기 + 만 14세 미만 가입 막기(카카오 연령대 동의항목, 1과 함께) | **사용자**(정보) + AI | 5-4-5 |

**출시 뒤**

| # | 할 일 | 누가 | 자세히 |
|---|---|---|---|
| 5 | 휴대폰 푸시 발송 (Supabase Edge Function + DB 웹훅/pg_cron, 또는 Worker. 공식 문서 확인 후 결정) | AI | 5-4-3 |
| 6 | 행사별 링크 미리보기(행사 이름·사진): Worker가 `/e/` 응답에 OG 태그를 넣는다 (2 뒤) | AI | 5-4-6 |
| 7 | 애매한 기능 3가지: 하나씩 사용자에게 의견 묻고 정한 뒤 진행 | AI가 먼저 제안 | 5-5 |
| 8 | 개인정보처리방침 법률 검토 (첫 실제 사용자 전 권장) | 사용자 | 5-4-5 |
| 10 | 행사 지우기 버튼 (지금 없음, DB는 주인 삭제 허용). 제안: '행사 정보·계좌 수정' 맨 아래 빨강, 하객 기록 0건일 때만 삭제, 있으면 숨기기(계좌 삭제 → 숨기기 버그와 같이). 지우면 하객 '나만 보는 메모'도 cascade로 사라지고 대표 사진 파일은 남으니 같이 지울 것. 사용자 테스트 행사 '예시'(12/11, 빈 행사)는 사용자가 정리 후 다시 말하기로 함 | **사용자 결정** 후 AI | 2026-12-16 대화 |
| 9 | 토스 송금 링크 허용 도메인을 실기기로 확인 (`remit.ts`) | 사용자(토스 앱) + AI | `verification.md` 1 |

---

## 0. 먼저 알아 둘 것

- 사용자는 한국어로 짧게 말한다. 결론부터 답하고, 사실·추정·의견을 나눈다. 작업을 마치면 답 끝에 `/dev` 미리보기 링크를 준다.
- 사용자가 "진행해줘", "올려줘"라고 하면 커밋 후 작업 브랜치와 `main`에 같은 커밋을 push하고, Pages 워크플로가 끝날 때까지 기다린다(`CLAUDE.md`의 배포 흐름).
- 비밀값(비밀 키 `sb_secret_…`, Supabase 접근 토큰)은 **절대 앱·워크플로·출력·커밋에 넣지 않는다.** 스테이징에는 테스트 데이터만 둔다.
- 클라우드 세션에서만 작업했다. 사용자 컴퓨터에는 연결하지 않았다.

## 1. 개발 환경 (새 세션에서 다시 준비할 것)

| 무엇 | 방법 |
|---|---|
| 의존성 | `pnpm install` |
| 타입 | `pnpm -r typecheck` |
| 단위 테스트 | `pnpm -r test` (packages/shared, 현재 31개) |
| 로컬 Postgres 16 | 없으면 `initdb` 후 `pg_ctl -D <dir> -o "-p 5499 -k /tmp" start` (postgres 사용자로). 이 세션은 `/var/tmp/pgonday`에 만들어 썼다 |
| DB·RLS 테스트 | `PGHOST=/tmp PGPORT=5499 PGUSER=postgres ./supabase/tests/run.sh` → 출력에 `ERROR`가 없어야 한다. `blocked ok`·`... _0` 같은 이름으로 기대값을 확인한다 |
| 화면 | `cd apps/web && npx vite build && npx vite preview --port 4317` → `http://localhost:4317/dev/...`를 Playwright로 390px 폭 스크린샷 (Chromium이 미리 설치돼 있음) |
| 스테이징 적용 | 아래 1-1 |

### 1-1. 스테이징 마이그레이션 적용

- 프로젝트 `onday-staging`(서울)이고, ref는 `apaxlwlqhlcziblnyvbs`다.
- 적용 방법: Supabase 관리 API `POST https://api.supabase.com/v1/projects/<ref>/database/query`에 `{"query": "<SQL>"}`를 보낸다. 헤더는 `Authorization: Bearer <개인 접근 토큰>`이다.
  - 토큰은 사용자에게 **안전한 방법으로** 받는다(클라우드 세션이면 `request_credential`로 `api.supabase.com`). 채팅에 붙여 넣게 하지 않는다.
- 이 세션은 스크래치 스크립트 두 개를 썼다. 세션이 끝나면 사라지니 다시 만든다.
  - `sbq.py`: stdin으로 받은 SQL을 실행한다.
  - `apply.py`: 아래 순서로 동작한다.
    1. `supabase_migrations.schema_migrations`(version, name)에 없는 `supabase/migrations/*.sql`를 파일 이름 순서로 고른다.
    2. 각 파일을 `begin; <파일>; insert into schema_migrations ...; commit;`으로 하나씩 실행한다.
    3. 실패하면 멈춘다.
- 적용 뒤에는 `notify pgrst, 'reload schema';`를 실행한다.
- 클라우드 환경 `onday`의 허용 호스트(2026-12-10): `api.supabase.com`, `supabase.com`(문서), `apaxlwlqhlcziblnyvbs.supabase.co`(스테이징 직접 요청), `wondaero.github.io`(배포 확인).
- 마지막으로 적용한 것: `20261208000000_gift_link_sender`.

## 2. 구조 한눈에

- `apps/web/src/pages/host/*`: 로그인 사용자 화면.
  - 달력(`CalendarPage`), 경조사(`DashboardPage`), 행사 상세(`EventDetailPage`), 행사 수정(`EventEditPage`).
  - 알림 보내기(`NotifyPage`), 알림(`NotificationsPage`), 지인(`PeoplePage`), 기록(`RecordPage` + `components/EntryForm`), 받은 내역 확인(`ReconcilePage`).
  - 참여(`JoinEventPage`), 엑셀(`ImportPage`, `components/LedgerSheetTools`).
- `apps/web/src/pages/guest/GuestEventPage.tsx`: 하객 화면 `/e/:slug?s=<측 코드>`. 측 코드가 있으면 그 계좌가 먼저 골라져 있고, '다른 계좌 보기'로 바꿀 수 있다.
- `apps/web/src/pages/LinkRequestsPage.tsx` (`/me/links`), `components/MatchingChoice.tsx`: 연동 요청과 연동 범위.
- `apps/web/src/components/Inbox.tsx`: 받은 소식(앱 알림함).
- `apps/web/worker`: Cloudflare Worker. 하객 쓰기(`/api/guest/contributions`)를 비밀 키(`SUPABASE_SECRET_KEY`, service_role 권한)로 처리한다.
- `packages/shared/src`: 타입(`db.ts`), 문구(`terms.ts`), 엑셀(`ledgerSheet.ts`), 알림 계산 등.
- 예시 화면: Supabase가 없거나 `/dev` 아래이면 `lib/demo.ts`의 예시 데이터로 돈다. 새 화면에도 예시 데이터를 넣어야 `/dev`에서 보인다.

## 3. 정해진 제품 결정 (사용자 확정. 바꾸려면 사용자에게 먼저 묻는다)

### 용어
- **말하기**
  - 기록 = '기록'.
  - 보낸/받은 것 = '보낸 마음 / 받은 마음'.
  - 금액 칸 이름 = '금액'.
- **이름 붙이기**
  - 내 행사 = '내 경조사', 남의 행사 = '지인 경조사'.
  - (2026-12-16 사용자 확정) 일정 목록 한 줄 = 배지 줄('내 경조사'/'지인 경조사', 오른쪽에 D-day·N일 전, 같은 날 첫 줄만) / 제목 / 요약 한 줄(보낸 마음·시간·장소·메모, 넘치면 '…'). 배지 문구는 줄이지 않는다('본인/지인'은 해 봤다가 되돌림).
  - '마음을 기억하다'라는 문구는 사용자가 별로라고 했다. 새로 쓰지 않는다.

### 기록 입력
- 행사 종류와 '언제'는 작은 칩(`chip chip-sm`)으로 고른다.
- '기타'를 고르면 직접 입력한다(`ledger_entries.custom_type`, 20자까지).
- **받은 마음 입력은 타이핑만 한다.** 지인 목록 검색·태그 기능이 없다. 저장할 때 같은 이름의 지인이 있으면 "같은 분인지" 묻는다.
- **엑셀 올리기:** 이미 있는 기록이나 확인 대기 중인 하객 신고와 겹치면 줄마다 '같은 분/다른 분/건너뛰기'를 고르게 한다(`classifyImport`). 같은 분이면 신고를 확인 처리한다.

### 공동 관리 (행사 함께 관리)
- 초대 링크 → 로그인 → **참여 요청** → 최초 등록자가 **수락하면서 권한을 고른다.** 비밀번호는 없다.
- 권한과 기본값:

  | 권한 | 기본값 |
  |---|---|
  | 행사 정보 수정 | 켜짐 |
  | 알림 보내기 | 켜짐 |
  | 계좌 추가 | 켜짐 |
  | 계좌 정보 수정 (남의 계좌 포함) | 꺼짐. 켤 때만 확인창을 띄운다 |
  | 계좌 맡기기 | 선택 |

- 계좌 관리자 = 그 계좌를 등록했거나 넘겨받은 사람이다. 예금주 이름과는 상관없다. 계좌 관리자는 자기 계좌를 늘 고칠 수 있다.
- 계좌 정보 변경은 `event_side_changes`에 남고, 구성원 모두가 본다.
- 초대 링크는 7일 동안 유효하다. 새 요청에만 적용되고, 이미 참여한 사람에게는 영향이 없다.
- 받은 내역과 금액은 그 계좌 관리자만 본다. 행사 전체 합계는 만들지 않는다.

### 하객이 마음 남기기
- 링크는 공통 1개와 계좌(측)마다 1개다. 각 링크에 '링크 복사'와 '공유하기'가 있다.
- 로그인하지 않고 남기면 주최 측에만 간다(확인 대기). 로그인하고 남기면 내 장부에도 남는다.

### 알림 보내기 = 앱 안 알림
- 사람별 링크(`/i/:token`)는 **삭제했다.** 링크가 새면 금액 이력이 노출됐기 때문이다.
- 보낼 때 계좌를 고른다. 기본은 **[공통] + 확인 경고**다. 예금주 이름이 같아도 자동으로 고르지 않는다.
- 받는 분 화면에서는 보낸 사람이 고른 계좌가 먼저 골라져 있고, 받는 분이 다른 계좌로 바꿀 수 있다.
- 앱 알림은 **나와 연동된 회원에게만** 간다(DB 정책이 강제). 나머지는 공유 링크로 알린다.
- 앱 알림에 금액 이력은 싣지 않는다.

### 연동 (번호로 아는 분과 잇기)
- 번호를 인증할 때 범위를 고른다: '골라서 / 모두 / 알리지 않음'(`profiles.link_scope`). 미리 골라 둔 값은 없다.
- 두 사람 모두 '알리지 않음'이 아닐 때만 요청이 생긴다. 요청에는 이름만 보이고, 금액·행사·건수는 보이지 않는다.
- '모두'면 묻지 않고 바로 연동한다.
- **연동은 두 사람 사이에 한 번만 정한다.** 한쪽이 수락하면 양쪽 장부가 함께 이어진다(`set_pair_link`).
  - 끊기는 누구나 언제든 할 수 있다.
  - 켜기는 요청을 받은 사람이나, 전에 직접 정한 사람만 할 수 있다(`decided_by`).
- **받은 마음 기록에 적은 번호로는 요청을 만들지 않는다.** 이미 연동된 사이면 그 기록도 이어진다.
- 같은 사람 판단 원칙(번호 기준, 자동으로 합치지 않음)은 `CLAUDE.md`를 따른다.

### 3-1. 사용자가 거절했거나 바꾼 것 (다시 제안하지 않는다)

새 세션이 '더 나은 방법'이라며 아래를 되살리는 것이 가장 흔한 방향 이탈이다. 사용자가 먼저 꺼내지 않으면 제안하지 않는다.

| 거절·변경된 것 | 대신 쓰는 것 | 이유 (사용자 말 요지) |
|---|---|---|
| 사람별 알림 링크 (`/i/토큰`) | 공통·계좌별 공개 링크 + 연동 회원은 앱 알림 | 단톡방에 한 링크로 올리는데 한 명씩 주기 번거롭다. 링크가 새면 금액 이력이 보였다 |
| 받은 마음 입력에서 지인 검색·태그로 고르기 | 타이핑만. 같은 이름이면 저장할 때 묻기 | 태그 등록은 이점이 없고, DB 조회도 없앤다 |
| 태그·받은 명단으로 연동 요청 만들기 | 보낸 마음 기록·번호 인증·범위 선택 때만 요청 | 위와 같음 |
| 공동 관리 초대 링크에 비밀번호 | 참여 요청 → 최초 등록자 수락 | 승인이 있으면 비밀번호는 불편만 늘린다 |
| 초대 링크에 권한 붙이기 | 수락할 때 권한 선택 | 링크가 새면 권한도 샌다 |
| 계좌 정보 수정을 누구나 / 아예 못 하게 | 권한으로 열되 기본은 닫힘, 켤 때만 확인창 | "일단 열되 디폴트는 닫혀 있게", "그 토글에만 확인창" |
| 알림 보낼 때 예금주 이름이 같으면 그 계좌 자동 선택 | 기본 [공통] + 확인 경고 | 이름이 같아도 사람이 확인해야 한다 |
| 받는 사람이 처음부터 계좌를 고르게 | 보낸 사람이 고른 계좌가 기본, 받는 사람이 바꿀 수 있음 | "신부가 신부 계좌로 보냈으면 신부 계좌가 디폴트지" |
| 연동을 한 방향씩 따로 묻기 | 두 사람 사이 한 번 | 두 번 묻는 것은 의미 없다 |
| 가입 때 연동 범위 기본값 | 기본값 없이 고르게 | 동의는 직접 골라야 한다 |
| 행사 전체 합계, 남의 계좌 금액 보기 | 계좌 관리자만 자기 계좌 금액 | 개인정보 원칙 (`CLAUDE.md`) |
| 슬로건 '마음을 기억하다'를 새 화면에 쓰기 | 지금 문구 유지 (2026-12-07 사용자: 대안이 없으니 유지) | 새 화면에 더 쓰지는 않는다 |
| 하객 화면 '화환 보내기' 자리 | 뺌 (2026-12-07) | 사용자: 일단 빼도 된다. 하객 '나만 보는 메모'와 축하·위로 글은 유지 |
| '낸 기록 / 받은 기록', '적기', '얼마' | '보낸 마음 / 받은 마음', '기록', '금액' | 사용자가 바꿈 |

### 3-2. 사용자 디자인 취향 (지적받은 것)

- 값이 채워진 입력칸이 비활성처럼 보이면 안 된다. 입력 바탕은 흰색, 테두리는 진하게(`--color-input-*`).
- 선택된 칩에 베이지 바탕 + 초록 글자 조합은 어색하다. 선택 = 옅은 초록 바탕 + ✓(`--brand-forest-50`).
- 같은 수준의 항목(예: '누구에게'와 '전화번호' 제목)은 같은 스타일로 맞춘다.
- 빠른 금액 버튼, 행사 종류, '언제' 같은 선택지는 작은 칩(`chip-sm`)으로. 큰 버튼은 주 행동에만 쓴다.
- 상단 종과 메뉴 아이콘에는 동그란 배경을 넣지 않는다. 배지 숫자는 가운데 정렬.
- 체크박스와 글자가 줄바꿈으로 떨어지면 안 된다(`.check-row`).
- 화면을 고치면 390px 스크린샷으로 직접 확인하고 나서 올린다.
- (2026-12-07 사용자 승인) Antigravity 디자인(`cdabbd6`)은 유지하되: 하객 '계좌번호 복사'는 주 버튼, 꼭 읽을 경고는 `.notice-warn`(왼쪽 포인트 선), 보조 버튼은 옅은 테두리(`--color-border-chip`), `backdrop-filter` 쓰지 않음, 달력 점 8px(글자 크게 9px)이고 고른 날에도 종류 색 유지.

### 기타 정해진 것 (2026-12-07)
- iOS 앱(앱스토어) 출시 계획 없음 → Sign in with Apple은 지금 필요 없다(`docs/verification.md` 4).
- (2026-12-08 사용자) **출시는 웹 + PWA만. 앱(스토어)은 당분간 만들지 않는다.** 알림은 PWA 웹 푸시로.
- (2026-12-09 사용자) **배포는 Cloudflare 무료(Workers).** Vercel도 검토했으나 Hobby 요금제가 비상업 전용이고 후원이 상업적 사용인지 애매해(정지 위험) 뺐다. 순서(2026-12-09 정정): 카카오를 먼저(또는 동시에) 시작한다. 카카오 Redirect URI는 Supabase 콜백 주소라 배포 주소와 무관하다.
- (2026-12-09) **로그인은 카카오만.** 구글은 전화번호를 기본으로 주지 않고, 인스타그램 로그인은 개인 계정용 API가 2024-12 종료돼 쓸 수 없다. 연동용 번호는 카카오 '전화번호' 동의항목(권한 신청 필요)으로 받는 것을 1순위로, 승인 전에는 연동 없이 출시(A안)하는 방향으로 제안함(사용자 최종 답 대기).
- (2026-12-08 사용자) **수익은 후원.** 후원 기능은 아직 없다(만들기 전에 방식·위치를 사용자와 정한다). 앱스토어에 낼 경우 개발자 후원은 인앱결제 규정 대상일 수 있다(미확인, 애플 심사 지침 3.1.1 확인 필요).
- 음력 매년 알림: **장례(기일)만** '음력으로 매년 알림'을 고를 수 있다(`reminder_overrides.lunar`, 사람·행사별). 윤달은 평달 같은 날, 없는 30일은 29일. 표는 2050년까지.

### 3-3. 방향 지키기 규칙

1. 3, 3-1, 3-2와 다른 방향이 낫다고 생각되면, **만들기 전에** 근거와 함께 묻는다. 묻지 않고 바꾸지 않는다.
2. '다음 할 일'에 없는 기능을 새로 만들거나 화면 구조를 바꾸지 않는다. 필요해 보이면 제안만 하고 사용자 답을 기다린다.
3. `supabase/tests/rls_smoke.sql`의 기대값은 위 결정을 지키는 장치다. 테스트를 통과시키려고 기대값을 바꾸지 않는다. 결정이 바뀐 경우에만 사용자 확인 후 고친다.
4. 사용자가 새로 정하거나 거절한 것은 **그 세션 안에서 바로** 3·3-1·3-2에 적는다. 이 문서가 최신이어야 다음 세션도 같은 방향으로 간다.
5. 사용자가 "왜 이렇게 했어?"라고 물으면 이 문서의 해당 줄을 근거로 답한다. 문서에 없으면 없다고 말한다.

## 4. 최근 커밋 (최신순)

| 커밋 | 내용 |
|---|---|
| (일정 이름) | 지인 경조사 일정이 마음 기록과 이어져 있으면 목록·상세 제목에 기록의 이름을 쓴다(`itemTitle`). 기록에서 이름을 고쳐도 일정 이름이 그대로라 달라 보이던 문제. 알림 제목(`calendar_items.title`)은 그대로 |
| (기록 창 버튼) | 일정 목록에서 '삭제' 뺌(상세에서만), '이 일정 지우기' 빨강, 기록 창 '닫기 \| 저장' 순서·같은 너비, 고친 내용이 있으면 닫기 전에 [저장 안 하고 닫기]/[저장] 묻기. 휴대폰 뒤로 가기·탭 이동은 아직 묻지 않음 |
| (목록 줄) | 달력 목록·경조사 탭 일정 줄: 배지 한 줄(오른쪽 D-day) / 제목 / 요약 한 줄 말줄임. 배지 문구는 그대로 |
| (벤치마킹) | 경조사노트 벤치마킹 3가지: ① 받은 내역 '감사 인사' 체크(`ledger_entries.thanked_at`, '인사 안 한 분만' 거르기, 남은 수) ② 지인 시트 '보낸/받은 마음' 차이 카드(사실만, 추천·평가 없음) ③ 메뉴 '한 해 정리'(`/host/stats`, RPC `my_ledger_yearly`, 본인 장부만, 해·종류별). 금액 추천·앱 잠금·N년 전은 넣지 않음. 스테이징 적용 완료(2026-12-15, Supabase 커넥터) |
| (CF 비밀값) | Supabase Auth 허용 주소에 `https://onday.eofhdnjs.workers.dev/**` 추가(관리 API). Worker 비밀값 `SUPABASE_SECRET_KEY`·`IP_HASH_SALT`는 사용자가 대시보드에서 넣음. **빌드용(Build) 칸이 아니라 위쪽 Variables and Secrets(런타임)에 넣어야 한다.** 확인: 없는 slug로 `/api/guest/contributions` → `not_found`(404)면 정상, `server_error`(502)면 비밀값 미적용 |
| (CF 주소) | Cloudflare 첫 배포 성공(main). 주소 `https://onday.eofhdnjs.workers.dev`: `workers_dev: true`로 켬, `VITE_SITE_ORIGIN`을 `build:cf`에 넣음. 남은 것: Worker 비밀값 2개(사용자), Supabase·카카오에 새 주소 등록 |
| (CF 준비) | Cloudflare 배포 준비: `wrangler.jsonc` `SUPABASE_URL` 채움, `build:cf` 스크립트(공개 값 내장). 로컬에서 `build:cf`+`wrangler deploy --dry-run` 통과. 사용자 Cloudflare 가입(2026-12-13), 이메일 인증 대기 |
| (금액 콤마) | 금액 입력칸 공통 부품 `components/AmountInput.tsx`: 적는 동안 천 단위 콤마, 중간 수정 시 커서 유지, '10만'처럼 한글 단위는 그대로. 기록·받은 내역 확인·다녀온 곳·하객 화면 4곳 |
| (카카오 권한) | 카카오 동의항목 권한 신청 절차·Supabase가 전화번호를 넘기지 않는 문제 확인 (`verification.md` 18) |
| (알림 목록) | `lib/reminders.ts`: 행사·달력·알림 설정을 `fetchAllPages`로 1000건씩 (5-5의 8번 끝남). 키 전환 실제 요청 확인 기록(`verification.md` 17) |
| (이번) | 카카오 로그인 휴대폰 시험 성공(사용자). MVP 할 일 1을 권한 신청만 남기고 정리 |
| `2a9e503` | 카카오 앱 개인 개발자 비즈 앱 전환 완료(사용자, 사업자번호 없이 본인인증+카카오비즈니스 약관). 동의항목: 닉네임 필수, 프로필 사진·이메일 선택. 전화번호·연령대·이름 등은 '권한 없음' → '추가 기능 신청'(검수) 필요. 재시험 대기 |
| `cfa57d6` | 카카오 로그인 첫 시험 KOE205. 원인: Supabase Auth가 Kakao scope에 `account_email`·`profile_image`·`profile_nickname`을 늘 넣는다(소스 `internal/api/provider/kakao.go`, 앱에서 뺄 수 없음). 해결: 카카오 앱을 개인 개발자 비즈 앱으로 전환(본인인증) → 동의항목에서 이메일(선택)·닉네임·프로필 사진 켜기. 전화번호 권한도 비즈 앱이 전제라 같이 진행 |
| `c6ed021` | 카카오 로그인 설정 완료(사용자): 카카오 Redirect URI·JS SDK 도메인·웹 도메인·Client Secret, Supabase Kakao provider(이메일 없이 허용) — API로 확인. 실제 로그인 시험 대기 |
| `2097eb7` | 카카오 앱 생성(ID 1687290, 사용자). JS 키를 Pages 빌드에, SDK 무결성 값은 빌드 때 계산. REST 키 `30b915cc63c7f999c72d7be5396203fd`(공개 가능)는 Supabase Kakao Client ID로 |
| `ed71fb5` | 출시 방식(웹+PWA, 앱 없음)·수익(후원) 결정 기록 |
| `7ba20ee` | 알림 권한 안내, 다녀온 곳 장부를 보낸 사람과 잇기(`20261208000000_gift_link_sender.sql`), 공통 링크 미리보기(OG), Worker 새 비밀 키 방식, 할 일을 MVP 기준으로 재정리 |
| `c262e5e` | 예전 JWT secret 폐기·예전 API 키 끔 완료 기록 (사용자가 대시보드에서, AI가 API로 확인) |
| `aa43b44` | 웹 빌드 키를 예전 anon(JWT)에서 publishable 키로 교체 (JWT secret 폐기 준비) |
| `c2e6015` | 스테이징 이메일 로그인 끔 (`external_email_enabled: false`, 사용자 승인. 되돌리려면 true). 지금 켜진 로그인 수단 없음, 카카오 설정 전 |
| `abe00bb` | 디자인 수정 6개(계좌 복사 주 버튼·경고 강조·보조 버튼 테두리·blur 제거·토큰화·달력 점), 화환 자리 삭제, 음력 기일 알림 (마이그레이션 `20261207020000_lunar_reminder.sql`, `packages/shared/src/lunar.ts`) |
| `ea69541` | 알림함, 연동 범위, `/i` 링크 삭제, 계좌별 공유하기 (마이그레이션 `20261207010000_inbox_and_link_scope.sql`) |
| `a3b96b6` | 계좌 정보 수정 권한을 켤 때만 확인창 |
| `7e94c31` | 공동 관리 참여 승인·권한·변경 기록·7일 (마이그레이션 `20261207000000_member_approval.sql`) |
| 그 전 | `custom_type`, 엑셀 겹침 처리, 문구 '마음', 칩·체크박스·종 아이콘 손질 |

`cdabbd6`은 사용자가 다른 도구(Antigravity)로 바꾼 디자인 커밋이다. 아래 5-3 참고.

## 5. 남은 일 (권하는 순서)

### 5-1. 보안 (2026-12-07 끝남)
- 노출됐던 예전 JWT secret(HS256)은 **폐기(revoked)**, 예전 anon·service_role 키는 **꺼짐**(관리 API로 확인). 새 서명 키 ES256 사용 중.
- 웹 빌드는 publishable 키(`sb_publishable_…`, `pages.yml`)를 쓴다. 노출된 개인 접근 토큰은 사용자가 삭제했다고 함.
- **Worker는 예전 service_role 키로는 더 이상 동작하지 않는다.** 배포할 때 새 secret 키(`sb_secret_…`)를 `wrangler secret put SUPABASE_SERVICE_ROLE_KEY`로 넣는다(사용자가 직접. 채팅에 붙이지 않는다). Worker는 `SUPABASE_SECRET_KEY`를 `apikey` 헤더에만 넣도록 고쳤고, 2026-12-10 스테이징에 실제 요청으로 동작을 확인했다(`verification.md` 17).
- 2026-12-10 재확인: 예전 anon·service_role 키는 REST·Auth 모두 401 `Legacy API keys are disabled`. 배포된 Pages 번들은 publishable 키만 담고 있다.

### 5-2. 작은 버그 (2026-12-08 끝남)
- 알림 권한 없는 공동 관리자: `NotifyPage`가 `member_can(id,'notify')`로 확인해 안내 + 공유 링크만 보여 준다. 예시는 `?perm=none`.
- 다녀온 곳 장부: `record_calendar_gift`가 알림 **보낸 사람**(`notifications_sent.created_by`)과, **연동된 사이일 때만** 잇는다(`20261208000000_gift_link_sender.sql`). 기존 테스트의 `linked_to_host`는 그 시점에 연동이 지워진 상태라 `unlinked_sender_not_linked`로 바꿨다(결정 변경에 따른 수정, 사용자 승인된 할 일).

### 5-3. 디자인
- Antigravity 디자인 수정 6개는 사용자 승인 후 반영했다(3-2 마지막 줄).

### 5-4. 출시를 막는 것
1. **카카오 로그인**
   - 로그인은 끝났다(2026-12-09 휴대폰 시험 성공). 남은 것은 맨 위 '다음 할 일' 1번(전화번호·연령대 동의항목 권한 신청, 카톡 공유 실제 시험).
2. **Worker 배포**
   - 배포됐는지 확인하지 못했다(이 작업 환경은 Cloudflare에 접근할 수 없다). 사용자가 Cloudflare 대시보드에서 확인한다.
   - 코드는 새 비밀 키에 맞췄다: 환경 변수 `SUPABASE_SECRET_KEY`(`sb_secret_…`), **`apikey` 헤더에만** 넣는다(새 키는 JWT가 아니라 `Authorization: Bearer`로 보내면 거절될 수 있음. 공식 문서 api-keys).
   - (2026-12-13) Cloudflare 계정 생성, Worker `onday`를 GitHub에 연결함(Workers Builds). 설정: Production branch `main`, Root directory `/apps/web`, Build `pnpm install --frozen-lockfile && pnpm run build:cf`, Deploy `npx wrangler deploy`, Preview builds 끔. GitHub 앱 권한은 onday 저장소만.
   - 주의: GitHub 저장소의 기본 브랜치가 옛 `claude/onday-repository-p82qnu`(12-07)다. Cloudflare가 처음에 그 브랜치를 잡아 빌드가 실패했다. 새 세션도 그 브랜치에서 시작할 수 있으니 `main`을 먼저 받는다(기본 브랜치 변경은 사용자 결정 대기).
   - 배포 순서는 `README.md` '배포': `wrangler secret put SUPABASE_SECRET_KEY`·`IP_HASH_SALT`, `vars.SUPABASE_URL`, 빌드 변수 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`(publishable)·`VITE_SITE_ORIGIN`. 비밀 키는 사용자가 직접 넣고 채팅에 붙이지 않는다.
   - 정적 미리보기에서는 `VITE_STATIC_PREVIEW`로 저장하지 않고 성공 처리한다.
3. **휴대폰 푸시 알림**
   - 서비스 워커에 받는 코드는 있지만 보내는 서버가 없다(`docs/verification.md` 10번).
   - 받은 소식은 지금 앱을 열어야 보인다.
   - 사용자가 "Supabase로 안 되냐"고 물었다. 후보: `notifications_sent` insert → Database Webhook(pg_net) → Edge Function에서 Web Push(VAPID), 매일 알림은 pg_cron. 무료 한도(Edge Function 호출 수)와 Deno에서 Web Push 라이브러리 동작은 공식 문서로 확인한 뒤 Worker와 비교해 사용자에게 제안한다.
4. **실DB 흐름 확인**
   - 로그인이 생긴 뒤 스테이징에서 아래를 직접 확인한다:
     - 참여 요청 → 수락
     - 엑셀 겹침 → 신고 확인 처리
     - 연동 → 앱 알림 → 하객 화면 → 마음 남기기
5. **개인정보처리방침**
   - 연동 범위와 앱 알림 내용을 반영해 문구를 고쳤다(`PrivacyPage.tsx`). [대괄호] 자리는 사용자 정보가 필요하다. 만 14세 미만 가입 막기는 카카오 연령대 동의항목으로 할지 카카오 설정 때 정한다(`verification.md` 9).
   - 법률 검토는 첫 실제 사용자 전에 권한다.
6. **링크 미리보기 (Open Graph)**
   - 2026-12-08: 공통 미리보기를 넣었다(`vite.config.ts`의 `ogTags`, `public/og.png`). 부고일 수 있어 문구는 중립, 이미지는 회색 로고만. 이미지 절대 주소는 빌드 변수 `VITE_SITE_ORIGIN`(Pages: `https://wondaero.github.io`).
   - 주의(추정): GitHub Pages는 `/e/...`를 404.html로 내보내 **HTTP 404**로 응답한다. 카톡·인스타 크롤러가 404 응답의 미리보기를 무시할 수 있다. Cloudflare(SPA 200 응답)에서는 문제없다. 실제 공유로 확인 못 함.
   - 다음: Worker 배포 뒤 `/e/:slug` 응답에 그 행사의 제목·날짜·대표 사진을 넣는다(`run_worker_first`에 `/e/*` 추가, `get_public_event` 1회 조회). 조의 행사는 회색 기본 이미지.

### 5-5. 애매한 기능: 사용자와 정한 뒤 진행
(하객 메모·화환은 정했다: 메모는 이미 동작해서 유지, 화환 자리는 뺐다.)
1. **'지인 경조사 기록'과 '보낸 마음 기록'의 입구가 둘이다.** 같은 일을 하니 합칠지 정한다.
2. **받은 마음 처리 상태(확인 전/확인/제외)가 화면마다 다르게 보인다.** 상태 이름과 표시를 하나로 정리한다.
3. **하객이 로그인 없이 남긴 기록을 나중에 내 장부로 가져오는 것(claim)이 그때 쓴 기기에서만 된다.** 다른 기기에서 가져오는 방법이 필요한지 정한다.

(2026-12-09 점검에서 더 나온 것. 사용자 답 대기)
4. **[개인정보] 계좌(측)를 지우면 그 계좌로 받은 기록이 최초 등록자에게 보인다.** `contributions.side_id`가 `on delete set null`이고, `side_id`가 비면 `can_manage_contribution_side`가 최초 등록자에게 보여 준다. 예: 신부가 자기 계좌를 지우면 신랑이 신부 측 받은 금액을 본다. 제안: 받은 기록이 있는 계좌는 지우지 못하게(또는 '숨김'만) 한다.
5. **[출시 흐름] 번호 인증이 막혀 있어 연동·앱 알림이 실제로는 동작하지 않는다.** 스테이징 `external_phone_enabled: false`, 문자 공급자 미정(`verification.md` 6). 연동은 번호 인증이 전제. 정할 것: MVP는 링크 공유만으로 내고 연동은 뒤로 / 국내 문자 공급자 연결 / 카카오 동의항목 전화번호(비즈앱·검수 필요, 미확인).
6. **매년 알림이 지인 경조사에도 기본으로 울린다.** 기본값 '매년 1주 전·당일'이 지인 결혼식(결혼 1주년)·지인 장례(1주기)에도 적용된다(`computeReminders`가 종류를 가리지 않음). 제안: 매년 알림 기본값은 내 경조사에만, 지인 것은 개별 알림에서 켤 때만.
7. **기일 기준 날짜가 장례 일정 날짜다.** 실제 돌아가신 날과 하루 이틀 다를 수 있다(양력·음력 모두). 제안: 장례 일정에 '돌아가신 날'을 선택 입력.

## 6. 주의할 함정

- `apps/web`에서 `tsc -p .`는 아무것도 검사하지 않는다. 반드시 `pnpm -r typecheck`(`tsc -b`)를 쓴다.
- Supabase는 한 요청에 1000행까지만 주고, 넘으면 조용히 잘린다. 목록은 `usePaged`로 나눠 받고, 전부 필요하면 `fetchAllPages`를 쓴다.
- 새 DB 함수는 Supabase가 anon에게 실행 권한을 자동으로 준다. 다음을 항상 지킨다:
  - `revoke execute ... from public, anon`
  - 필요한 역할에만 grant
  - SECURITY DEFINER 함수에는 `set search_path = ''`
  - 정책 안에서는 `(select auth.uid())`로 감싼다
- **정책이 호출하는 함수는 그 역할(authenticated)에 실행 권한이 있어야 한다.**
  - 그래서 남끼리의 연동 여부를 묻는 `linked(a, b)`는 숨기고, 정책에는 `linked_with_me(p)`를 쓴다.
- `alter type ... add value`는 같은 트랜잭션 안에서 그 값을 쓰면 실패한다.
  - `notify_channel`의 `'in_app'`은 마이그레이션 안에서는 쓰지 않았다.
- RLS 테스트에서 `\gset`으로 받은 값을 다른 사용자 역할에서 쓸 때는, 그 사용자가 그 행을 읽을 수 있는지 확인한다.
  - 못 읽으면 `set_config('test.x', ...)`와 `current_setting`으로 넘긴다.
- Playwright로 `/dev` 화면을 열 때 경로는 `http://localhost:4317/dev/...`다. `/onday/dev`가 아니다.
- 조의 모드는 회색 톤만 쓴다. 디자인 값은 `tokens.css` 토큰만 쓴다. 제목 폰트 문구를 바꾸면 폰트를 다시 만든다(`docs/fonts.md`).

## 7. 미리보기 주소

- 목록: https://wondaero.github.io/onday/dev
- 행사 상세: https://wondaero.github.io/onday/dev/host/events/demo
- 행사 수정: https://wondaero.github.io/onday/dev/host/events/demo/edit (`?as=cohost`를 붙이면 공동 관리자 시점)
- 알림 보내기: https://wondaero.github.io/onday/dev/host/events/demo/notify
- 알림·받은 소식: https://wondaero.github.io/onday/dev/host/notifications
- 연동: https://wondaero.github.io/onday/dev/me/links
- 하객 화면: https://wondaero.github.io/onday/dev/e/demo?s=br
- 기록: https://wondaero.github.io/onday/dev/host/records/new
