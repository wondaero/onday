# 인수인계 메모 (2026-12-07 기준)

다른 AI·개발자가 이 문서와 `CLAUDE.md`만 읽고 바로 이어서 작업할 수 있게 정리했다.
**작업 규칙(의견 먼저, 배포 흐름, 검증, 디자인·개인정보 원칙)은 `CLAUDE.md`가 기준이다.** 여기에는 지금 상태, 정해진 제품 결정, 남은 일을 적는다.
확인하지 못한 외부 사양은 `docs/verification.md`에 있다.

## ▶ 다음 할 일 (위에서부터. 끝나면 지우고 4번 '최근 커밋'에 적는다)

| # | 할 일 | 누가 | 자세히 |
|---|---|---|---|
| 1 | 알림 권한 없는 공동 관리자: 알림 보내기 화면에 안내 | AI | 5-2-1 |
| 2 | 다녀온 곳 금액 적기: 장부를 알림 보낸 사람(연동된 경우만)과 잇기 | AI | 5-2-2 |
| 3 | 노출된 JWT secret 교체·접근 토큰 폐기 | **사용자** (AI는 답할 때마다 한 줄로 알림) | 5-1 |
| 4 | Antigravity 디자인 의견 받기 → 반영 | **사용자 답 대기** | 5-3 |
| 5 | Worker 배포 상태 확인, 안 됐으면 배포 방법 정리 | AI (배포는 사용자 확인 후) | 5-4-2 |
| 6 | 카카오 로그인 설정 (공식 문서 확인 → 코드·설정 안내) | AI + 사용자(카카오 앱 정보) | 5-4-1 |
| 7 | 휴대폰 푸시 발송 (Worker + VAPID) | AI | 5-4-3 |
| 8 | 로그인 생긴 뒤 스테이징 실흐름 확인 | AI | 5-4-4 |
| 9 | 애매한 기능 4가지: 하나씩 사용자에게 의견 묻고 정한 뒤 진행 | AI가 먼저 제안 | 5-5 |
| 10 | 개인정보처리방침 법률 검토 권고 | 사용자 | 5-4-5 |

---

## 0. 먼저 알아 둘 것

- 사용자는 한국어로 짧게 말한다. 결론부터 답하고, 사실·추정·의견을 나눈다. 작업을 마치면 답 끝에 `/dev` 미리보기 링크를 준다.
- 사용자가 "진행해줘", "올려줘"라고 하면 커밋 후 작업 브랜치와 `main`에 같은 커밋을 push하고, Pages 워크플로가 끝날 때까지 기다린다(`CLAUDE.md`의 배포 흐름).
- 비밀값(service_role 키, JWT secret, Supabase 접근 토큰)은 **절대 앱·워크플로·출력·커밋에 넣지 않는다.** 스테이징에는 테스트 데이터만 둔다.
- 클라우드 세션에서만 작업했다. 사용자 컴퓨터에는 연결하지 않았다.

## 1. 개발 환경 (새 세션에서 다시 준비할 것)

| 무엇 | 방법 |
|---|---|
| 의존성 | `pnpm install` |
| 타입 | `pnpm -r typecheck` |
| 단위 테스트 | `pnpm -r test` (packages/shared, 현재 27개) |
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
- 마지막으로 적용한 것: `20261207010000_inbox_and_link_scope`.

## 2. 구조 한눈에

- `apps/web/src/pages/host/*`: 로그인 사용자 화면.
  - 달력(`CalendarPage`), 경조사(`DashboardPage`), 행사 상세(`EventDetailPage`), 행사 수정(`EventEditPage`).
  - 알림 보내기(`NotifyPage`), 알림(`NotificationsPage`), 지인(`PeoplePage`), 기록(`RecordPage` + `components/EntryForm`), 받은 내역 확인(`ReconcilePage`).
  - 참여(`JoinEventPage`), 엑셀(`ImportPage`, `components/LedgerSheetTools`).
- `apps/web/src/pages/guest/GuestEventPage.tsx`: 하객 화면 `/e/:slug?s=<측 코드>`. 측 코드가 있으면 그 계좌가 먼저 골라져 있고, '다른 계좌 보기'로 바꿀 수 있다.
- `apps/web/src/pages/LinkRequestsPage.tsx` (`/me/links`), `components/MatchingChoice.tsx`: 연동 요청과 연동 범위.
- `apps/web/src/components/Inbox.tsx`: 받은 소식(앱 알림함).
- `apps/web/worker`: Cloudflare Worker. 하객 쓰기(`/api/guest/contributions`)를 service_role로 처리한다.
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

## 4. 최근 커밋 (최신순)

| 커밋 | 내용 |
|---|---|
| `ea69541` | 알림함, 연동 범위, `/i` 링크 삭제, 계좌별 공유하기 (마이그레이션 `20261207010000_inbox_and_link_scope.sql`) |
| `a3b96b6` | 계좌 정보 수정 권한을 켤 때만 확인창 |
| `7e94c31` | 공동 관리 참여 승인·권한·변경 기록·7일 (마이그레이션 `20261207000000_member_approval.sql`) |
| 그 전 | `custom_type`, 엑셀 겹침 처리, 문구 '마음', 칩·체크박스·종 아이콘 손질 |

`cdabbd6`은 사용자가 다른 도구(Antigravity)로 바꾼 디자인 커밋이다. 아래 5-3 참고.

## 5. 남은 일 (권하는 순서)

### 5-1. 보안: 사용자가 직접 할 일 (가장 급함)
- 예전 대화에서 Supabase **JWT secret**과 **개인 접근 토큰**이 노출됐다(스크린샷 포함).
- 사용자에게 다음을 요청한다:
  1. 대시보드에서 JWT secret을 교체한다(또는 새 JWT 서명 키로 옮긴다).
  2. 노출된 접근 토큰을 폐기하고 새로 발급한다.
- 교체 뒤에는 anon 키가 바뀌므로 Pages 빌드 변수도 갱신해야 할 수 있다. Pages 워크플로가 어디서 값을 읽는지 확인한다.

### 5-2. 바로 고칠 작은 버그
1. **알림 권한이 없는 공동 관리자의 알림 보내기 화면**
   - 지금은 보내기를 누르면 실패 알림만 뜬다. DB는 막고 있다.
   - `NotifyPage`에서 `get_event_members`로 내 `can_notify`를 확인하고, 권한이 없으면 안내만 보여 준다. 최초 등록자는 늘 가능하다.
2. **다녀온 곳 금액을 적을 때 장부가 엉뚱한 사람으로 이어짐**
   - `record_calendar_gift`(`20261205050000_ledger_followup.sql` 이후 정의)는 `counterpart_profile_id`를 **행사 최초 등록자**(`e.owner_id`)로 넣는다.
   - 공동 관리자가 보낸 알림이면 **보낸 사람**(`notifications_sent.created_by`)으로 이어야 한다.
   - 그 사람과 연동된 사이일 때만 잇는 것이 원칙에 맞다(`public.linked`).
   - 새 마이그레이션으로 함수를 다시 만들고, `rls_smoke.sql`에 테스트를 추가한다.

### 5-3. 디자인: 사용자 피드백 대기
- 사용자가 Antigravity로 디자인을 바꿨다(`cdabbd6`). 평가는 해 두었고, 사용자가 "다시 확인하고 말해 주겠다"고 한 상태다.
- 제안해 둔 수정:
  1. 계좌 복사 버튼을 다시 주 버튼으로.
  2. 경고 안내 강조.
  3. 보조 버튼 테두리.
  4. `backdrop-filter` 제거(성능).
  5. 하드코딩한 색·크기를 토큰으로.
  6. 달력 점 표시.
- 사용자가 답하기 전에는 손대지 않는다.

### 5-4. 출시를 막는 것
1. **카카오 로그인**
   - 아직 설정 전이다. 실제 사용자는 로그인, 참여 요청, 연동, 받은 소식을 하나도 못 쓴다.
   - Supabase Auth의 Kakao provider 설정, 리디렉션 URL, 동의 항목은 공식 문서로 확인하고 진행한다. 사용자에게 카카오 개발자 앱 정보가 필요하다.
2. **Worker 배포**
   - 배포됐는지 확인하지 못했다. 하객의 마음 남기기(`/api/guest/contributions`)가 실서비스에서 동작하는지 확인한다.
   - 정적 미리보기에서는 `VITE_STATIC_PREVIEW`로 저장하지 않고 성공 처리한다.
3. **휴대폰 푸시 알림**
   - 서비스 워커에 받는 코드는 있지만 보내는 서버가 없다(`docs/verification.md` 10번).
   - 받은 소식은 지금 앱을 열어야 보인다. Worker에 Web Push 발송(VAPID)을 붙이는 방향을 검토한다.
4. **실DB 흐름 확인**
   - 로그인이 생긴 뒤 스테이징에서 아래를 직접 확인한다:
     - 참여 요청 → 수락
     - 엑셀 겹침 → 신고 확인 처리
     - 연동 → 앱 알림 → 하객 화면 → 마음 남기기
5. **개인정보처리방침 검토**
   - 연동 범위와 앱 알림 내용을 반영해 문구를 고쳤다(`PrivacyPage.tsx`). 출시 전에 법률 검토를 권한다.

### 5-5. 애매한 기능: 사용자와 정한 뒤 진행
1. **'지인 경조사 기록'과 '보낸 마음 기록'의 입구가 둘이다.** 같은 일을 하니 합칠지 정한다.
2. **받은 마음 처리 상태(확인 전/확인/제외)가 화면마다 다르게 보인다.** 상태 이름과 표시를 하나로 정리한다.
3. **하객이 로그인 없이 남긴 기록을 나중에 내 장부로 가져오는 것(claim)이 그때 쓴 기기에서만 된다.** 다른 기기에서 가져오는 방법이 필요한지 정한다.
4. **하객 메모와 화환 자리:** 화면에 자리만 있다. 실제 기능 범위를 정한다.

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
