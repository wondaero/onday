# "확인 필요" 항목 확인 기록

기준일: 2026-12-05. 각 항목은 **확인됨 / 일부 확인 / 확인 못 함**으로 구분하고, 그에 따른 구현 결정을 적는다.
공식 문서로 확인하지 못한 것은 추측으로 구현하지 않았다.

---

## 1. 토스 송금 링크 (받는 사람·금액 미리 채우기) — 확인 못 함 (공식 문서 없음)

**찾은 것**
- 공식 개발자 문서에서 개인 간 송금을 미리 채우는 링크 스펙은 찾지 못했다.
- 커뮤니티에서는 `supertoss://send?bank=…&accountNo=…&amount=…` 형식의 앱 스킴을 쓴다. 출처는 개인 개발자 프로젝트와 블로그다. 이 스킴을 쓰는 오픈소스 PR에도 "send 경로와 파라미터 이름에 대한 공식 문서는 없다"고 적혀 있다.
- 토스페이먼츠 개발자 커뮤니티의 글에는, 토스 앱 "QR로 송금받기"가 만든 링크에 `amount`, `bank`, `accountNo`, `origin=qr` 파라미터가 붙는 예시가 있다. 이것도 공식 스펙 문서는 아니다.
- 앱인토스(토스 미니앱) 정책 답변에 따르면, 미니앱에서 토스 내부 기능을 딥링크로 호출하는 것은 허용되지 않는다. 우리 서비스는 미니앱이 아니므로 직접 해당하지는 않는다.

**결정 (현재 구현)**
- 우리가 토스 송금 링크를 **생성하지 않는다.** 주최자가 토스 앱에서 직접 만든 본인 송금 링크(https)를 붙여 넣으면 그 링크를 연다. 관련 필드는 `event_sides.toss_link`다.
- 금액 자동 입력은 하지 않는다. 하객 화면에는 "송금 앱에서 금액을 직접 입력해 주세요"라고 안내한다.
- 피싱 방지를 위해 허용 도메인 목록을 둔다(`packages/shared/src/remit.ts`). **현재 목록(`toss.me`, `toss.im`)은 추정이다.** 출시 전에 토스 앱에서 실제로 만들어지는 송금 링크의 도메인을 실기기로 확인하고 목록을 고쳐야 한다.

**결정이 필요한 것 (사용자)**
- 비공식 `supertoss://send` 스킴을 쓰면 계좌와 금액을 미리 채울 수 있다. 다만 다음 위험이 있다.
  - 예고 없이 바뀔 수 있다 (가능성 중간, 영향 큼: 송금 버튼이 고장 남).
  - 앱이 없는 기기에서는 동작하지 않는다.
  - 토스 약관상 허용되는지 확인되지 않았다.
- 쓰려면 토스에 제휴·허용 여부를 문의하는 것을 권한다.

## 2. 카카오페이 송금 링크 — 일부 확인

**확인됨 (카카오페이 공식 개발자 포럼 답변)**
- "사전에 금액을 지정하여 보낼 수 있는 코드송금 링크 발급 기능은 제공하지 않"는다. 송금코드 링크로 들어온 사람이 금액을 직접 입력한다.
- 코드송금 받기는 카카오페이 회원 간 카카오페이머니 송금만 된다. 다른 은행 계좌로 보내는 기능은 지원하지 않는다.

**확인 못 함**
- 카카오페이 공식 정적 가이드("계좌송금 앱링크 가이드", `t1.daumcdn.net/kakaopay/static/guide/account-remittance-app-link/`)가 있다. 검색 결과 요약을 보면 `kakaopay://money/to/bank` 형식으로 계좌와 금액을 채울 수 있다고 한다.
- 그러나 이 작업 환경의 네트워크 정책 때문에 해당 호스트에 접속하지 못해 **원문을 읽지 못했다.** 이용 조건(제휴·등록 필요 여부)과 파라미터를 확인하지 못했으므로 구현하지 않았다.

**결정 (현재 구현)**
- 주최자가 카카오페이에서 만든 본인 송금코드 링크(`https://qr.kakaopay.com/…`)를 붙여 넣으면 그 링크를 연다. 필드는 `event_sides.kakaopay_link`다. 금액은 하객이 직접 입력한다.
- 다음 단계: 위 가이드 원문을 확인한다. 개인 서비스가 조건 없이 쓸 수 있다면 "계좌·금액이 채워진 카카오페이 송금" 버튼을 추가한다.

## 3. 일반 은행 앱 (계좌 미리 채워 열기) — 확인 못 함

- 은행별로 계좌·금액을 미리 채워 여는 공식 공개 스펙은 찾지 못했다. 은행 수가 많아 전수 조사하지 못했다.
- **결정:** "계좌번호 복사" 버튼 + "사용하시는 은행 앱에서 보내 주세요" 안내만 둔다. 은행 앱 딥링크는 넣지 않는다. 비공식 스킴은 바뀌면 조용히 고장 나므로 넣지 않는다.
- 앱 내 직접 이체는 만들지 않는다 (브리프 결정 유지).

## 4. 애플 로그인 (iOS 앱 출시 시) — 일부 확인

- 근거: App Store Review Guidelines 4.8 "Login Services", https://developer.apple.com/app-store/review/guidelines/ . 페이지 표기상 최종 수정일은 2026-10-16이다.
- **주의:** 도구 한계로 원문을 그대로 받지 못하고 요약본으로 읽었다. iOS 출시 전에 원문으로 다시 확인할 것.
- 내용 요지:
  - 제3자·소셜 로그인(카카오 등)으로 주 계정을 만들게 하면, **동등한 대체 로그인 수단**을 함께 제공해야 한다.
  - 그 수단은 세 조건을 모두 갖춰야 한다: ① 수집 정보를 이름·이메일로 제한, ② 이메일 비공개 선택 가능, ③ 동의 없이 광고 목적으로 사용 행태를 수집하지 않음.
  - 예외는 다음과 같다: 자체 계정 시스템만 쓰는 경우, 교육·기업 계정, 정부·업계 신원확인(전자신분증 등), 특정 제3자 서비스의 클라이언트 앱 등.
- **판단:** 온데이는 카카오 로그인을 쓴다. 보조 수단인 "전화번호 + 문자 인증"은 전화번호를 수집하므로 조건 ①을 충족하지 못한다. 따라서 iOS 앱에서는 **Sign in with Apple을 넣는 것이 사실상 필요**하다. 웹(PWA)에는 이 규정이 적용되지 않는다.

## 5. Cloudflare Workers 정적 자산 + SPA 라우팅 — 확인됨

- 근거: https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/
- `assets.not_found_handling: "single-page-application"`으로 설정하면, 일치하는 파일이 없는 경로에 `index.html`을 200으로 응답한다.
- `assets.run_worker_first: ["/api/*"]`로 설정하면 API 경로만 Worker 코드로 보낸다.
- 로컬 `wrangler dev`에서 확인했다.
  - `/e/abc123`, `/host/ledger` → `index.html` 200
  - `/api/health` → Worker 200
  - `/api/nope` → 404

## 6. 브리프에 없지만 구현하다 확인이 필요해진 것

| 항목 | 상태 | 영향 |
|---|---|---|
| Supabase Kakao 로그인에 카카오 "이메일" 동의항목(비즈앱 전환)이 필요한지 | 확인 못 함 | 필요하다면 카카오 비즈앱 전환(사업자 정보)을 해야 로그인이 열린다. Supabase 대시보드의 Kakao 설정과 카카오 개발자 콘솔에서 확인할 것 |
| Supabase Auth 문자 인증에 쓸 한국 SMS 공급자 | 확인 못 함 | 기본 공급자(Twilio 등)는 국내 발송 비용과 도달률이 불확실하다. Supabase "Send SMS Hook"으로 국내 업체에 연결하는 방안을 검토할 것 |
| Supabase 무료 플랜 비활성 일시정지 기준 | 브리프 기준을 따름, 재확인 안 함 | Worker Cron(매일 1회 `ping()` RPC)으로 대응했다 |
| iOS 웹 푸시 (16.4+, 홈 화면 추가 시에만) | 브리프 기준을 따름 | 설치 안내 화면에 반영했다 |

## 7. Supabase Storage (대표 사진) — 일부 확인

이 세션에서 supabase.com 문서를 직접 열 수 없었다(네트워크 차단). 그래서 검색 결과에 인용된 공식 문서 내용으로만 확인했다.
- 공개 버킷은 URL로 내려받을 때 정책이 필요 없다. 덮어쓰기와 삭제에는 SELECT 정책도 필요하다. → 확인됨 (검색 인용). 그래서 SELECT 정책을 구성원과 행사 폴더 범위로 좁혀 두었다.
- `storage.foldername(name)`은 폴더 경로를 배열로 돌려주고, `[1]`이 첫 폴더다. → 확인됨 (검색 인용). 다만 구현에서는 쓰지 않고 `split_part`와 uuid 형식 검사를 썼다. 형변환 오류를 피하기 위해서다.
- `getPublicUrl`은 정책이 필요 없고, 버킷이 공개인지 검사하지 않는다. → 확인됨 (검색 인용).
- 무료 플랜: 파일 저장 1GB, 파일 하나에 최대 50MB(전역 상한, 버킷 상한은 이보다 낮게만 설정 가능). → 확인됨 (검색 인용). 그래서 브라우저에서 긴 변 1600px JPEG로 줄여 올리고, 버킷 상한은 2MB로 두었다.
- SQL `insert into storage.buckets (id, name, public)`는 문서 예시에 있다. `file_size_limit`, `allowed_mime_types` 열이 있다는 것도 문서에 나온다. 그러나 이 열들을 SQL insert에 넣는 예시는 찾지 못했다(JS `createBucket` 옵션으로만 나옴). → **확인 필요**: 마이그레이션 적용이 실패하면 버킷을 대시보드에서 만들고(공개, 2MB, image/jpeg·image/webp), insert 문은 지운다.
- 정책 동작은 실제 Supabase가 아니라 로컬 스텁(`storage.objects`만 흉내)에서 시험했다. 실제 업로드는 연결 후 다시 확인해야 한다.

## 8. 카카오톡 공유 (JavaScript SDK) — 일부 확인

- 친구 목록·메시지 API는 받는 사람도 앱에 연결·동의해야 하고 권한 심사가 필요하다 → 쓰지 않는다. 사용자가 카카오톡에서 직접 받을 사람을 고르는 "카카오톡 공유"(`Kakao.Share.sendDefault`)만 쓴다. 검색으로 확인한 공식 문서 내용이다.
- v1(Legacy) SDK는 2026-12-31 지원 종료. 모듈명은 `Kakao.Link` → `Kakao.Share`로 바뀌었다. 검색 인용으로 확인했다.
- 최신 버전은 2.8.3으로 검색되지만, 캐시된 다른 사본에는 2.7.4로 나온다. → **확인 필요**. 버전은 `VITE_KAKAO_SDK_VERSION`으로 바꿀 수 있다.
- integrity(SRI) 해시 → **미확인**. 이 작업 환경에서는 카카오 CDN과 문서 접근이 프록시에서 막혀(403) 파일을 받아 계산할 수 없었다. 추측해 넣지 않고 빌드 변수로 받는다. 값이 없으면 버튼이 숨겨진다.
- feed 템플릿 필드(`content.title/description/imageUrl/link`, `buttons`)는 기존 SDK 지식과 데브톡 사용 예로 작성했다. 공식 피드 템플릿 문서를 직접 열어 보지는 못했다 → 실제 키로 공유해 보고 확인해야 한다.

## 12. 한 번에 받는 행 수 (Supabase API max rows) — 확인됨 (2026-12-06)

- **확인됨**: Supabase 프로젝트는 기본적으로 한 요청에 최대 1,000행만 돌려준다. 테이블·뷰·함수(setof) 모두 해당. 프로젝트 API 설정에서 바꿀 수 있고, 공식 문서는 낮게 두라고 권한다. 더 받으려면 `range()`로 나눠 받으라고 안내한다.
  - 출처: https://supabase.com/docs/reference/javascript/limit , https://supabase.com/docs/guides/local-development/cli/config (`api.max_rows` 기본 1000)
- **구현 결정**:
  - 목록은 30건씩 나눠 받는다 (`lib/usePaged.ts`, 무한 스크롤). 사람별 횟수·금액은 서버 함수 `my_people`에서 계산한다 (한 번에 최대 100명).
  - '전부'가 필요한 작업(엑셀 내려받기, 올릴 때 중복 확인)만 1000건씩 끝까지 받는다 (`lib/ledgerAll.ts`). 그것도 누를 때만.
  - **주의**: 프로젝트 설정에서 max rows를 1000보다 낮추면 `ledgerAll`의 '덜 받으면 끝' 판단이 틀린다. 낮추려면 `CHUNK`도 같이 낮출 것.
- **확인 못 함**: PostgREST `or()` 안의 `ilike`에서 `*`를 `%` 대신 쓰는 문법 (받은 기록 찾기). PostgREST 문서에 있는 것으로 알지만 이 세션에서 원문을 열어 확인하지 못했다. 실제 Supabase에 연결한 뒤 찾기가 되는지 확인할 것.
- **남은 일 (2차)**: 알릴 분 고르기·기록 화면·경조사 탭·달력은 아직 장부(또는 지인) 전체를 받는다.

## 13. 권한 규칙(RLS) 속도 — 확인됨 (2026-12-06)

- **확인됨**: Supabase RLS 성능 안내는 정책 안의 `auth.uid()`를 `(select auth.uid())`로 감싸라고 권한다. 감싸면 Postgres가 initPlan으로 쿼리마다 한 번만 부르고 결과를 모든 행에 쓴다. 결과는 같다. 행 값에 따라 바뀌는 함수에는 쓸 수 없다.
  - 출처: https://supabase.com/docs/guides/database/postgres/row-level-security-performance , https://supabase.com/docs/guides/troubleshooting/rls-performance-and-best-practices-Z5Jjwv
- **구현 결정**: `20261206100000_rls_initplan.sql`이 public 스키마 정책 중 감싸지 않은 `auth.uid()`를 모두 감싼다(20개). 남으면 마이그레이션이 실패한다. 테스트(`rls_smoke.sql`)가 감싸지 않은 정책 0개를 확인한다. **새 정책은 처음부터 `(select auth.uid())`로 쓴다.**
- **측정 못 함**: 로컬 테스트의 `auth.uid()`는 흉내(supabase_stub.sql)라 감싸기 전후 속도 차이는 실제 Supabase에서만 잴 수 있다.

## 14. 건수 세기(count) — 측정 (2026-12-06, 로컬 Postgres)

- 내 장부 20만 건 + 한 행사 받은 기록 500건, RLS 켠 상태: 그 행사 건수 세기 0.25ms(event_id 인덱스), 첫 쪽 30건 0.36ms, 조건 없이 내 장부 전체 세기 70ms(표 전체 읽기).
- **구현 결정**: 넓은 범위를 세지 않는다. 받은 기록 'N명'은 첫 쪽 요청에 `count: 'exact'`로 같이 받아 요청 수를 늘리지 않는다.

## 15. 실제 Supabase 스테이징 적용 — 확인됨 (2026-12-06)

- 프로젝트 `onday-staging`(서울)에 마이그레이션 28개 적용. 적용 기록은 Supabase CLI와 같은 `supabase_migrations.schema_migrations`에 남겼다 (나중에 `supabase db push`로 이어 쓸 수 있게).
- 실제 서버는 **Postgres 17**(로컬 테스트는 16). 적용·동작 테스트에서 차이는 나오지 않았다.
- 확인한 것: 표 17개 모두 RLS, 정책 32개 모두 `(select auth.uid())`, SECURITY DEFINER 함수 모두 search_path 고정,
  `auth.uid()`가 `request.jwt.claims`의 sub로 동작, 가입 시 profiles 자동 생성, 같은 번호·다른 이름은 따로 + 표시, 합치기 메모,
  다른 사용자·비로그인에게 장부·지인·합친 기록이 보이지 않음 (테스트는 트랜잭션 안에서 하고 되돌림 — 남은 데이터 0건 확인).
- **흉내 환경에서 못 잡던 것**: Supabase는 public 스키마의 새 함수에 anon 실행 권한을 자동으로 준다 → 로그인 전용 함수 20여 개를 비로그인도 부를 수 있었다.
  `20261206130000_revoke_anon_exec.sql`로 공개 페이지용 4개(get_public_event, get_invitation, get_join_info, ping)만 남김.
  (`rls_auto_enable`은 프로젝트 만들 때 'RLS 자동 켜기'로 Supabase가 만든 이벤트 트리거 함수라 건드리지 않음)
- 프로젝트 생성 시 'Grant API access to new tables automatically'를 켰다: 마이그레이션이 표 권한을 따로 주지 않기 때문. 실제 오픈 전에 표마다 필요한 권한만 주는 마이그레이션으로 바꾸는 것을 검토.
- 앱 연결(2026-12-06): Pages 빌드에 스테이징 주소·anon 키를 기본값으로 넣었다(`.github/workflows/pages.yml`, 저장소 Variables가 있으면 우선). 이 작업 환경에서는 GitHub Actions 변수 API가 막혀 있어 파일에 넣음.
  anon 키는 JWT role이 anon인 것을 확인하고 넣었다. 예시(/dev)는 `VITE_SHOW_DEV=true`로 계속 연다.
  로그인 설정: Site URL `https://wondaero.github.io/onday/`, Redirect URL에 같은 주소와 로컬(5173·4317) 추가.
  이 작업 환경의 브라우저는 *.supabase.co에 접속하지 못해(관리 API만 허용) 브라우저→서버 호출은 휴대폰에서 확인해야 한다.
- 이메일 로그인이 Supabase 기본값으로 켜져 있다(앱에는 이메일 화면 없음). 실제 오픈 전에 끌지 결정할 것.
- 아직 확인 못 함: 카카오 로그인(OAuth 설정 전), Storage 정책 실제 업로드, Worker(service_role) 경유 하객 쓰기, 브라우저에서 앱 연결.

## 16. 1000건 제한 대응 (2026-12-06)

- 실제 서버 `max_rows` = 1000 확인 (관리 API의 PostgREST 설정).
- 장부를 통째로 받던 화면 4곳을 바꿈: 알릴 분 고르기(관계별 묶음, 펼친 그룹만 100명씩, 최종 명단은 `notify_recipients`로 1000명씩),
  기록 적기(서버 검색), 달력·경조사 탭(낸 기록·행사 없는 받은 기록만, `fetchAllPages`로 1000건씩 끝까지).
- 달력이 내 경조사에서 받은 기록을 날짜에 한 건씩 띄우던 문제도 함께 없앰 (실제 서버 데이터에서만 드러났을 문제).
- 확인 못 함: PostgREST `or=(direction.eq.given,event_id.is.null)` 필터를 실제 서버에서 브라우저로 호출해 보지 못함(이 작업 환경은 *.supabase.co 접속 불가). PostgREST 문서의 문법대로 썼다. 로그인 연결 뒤 확인.

## 17. Supabase 새 API 키 — 실제 요청으로 확인 (2026-12-10)

공식 문서(supabase.com/docs/guides/api/api-keys)는 이 세션에서 처음에 접속이 막혀 읽지 못했다. 아래는 스테이징에 직접 보낸 요청 결과(사실)다.
- 관리 API: 예전 HS256 JWT secret `revoked`(2026-12-07 13:41 UTC), 서명 키는 ES256 하나. 예전 API 키 `enabled: false`.
- 예전 anon·service_role 키: `/rest/v1/rpc/ping`, `/auth/v1/settings` 모두 401 `Legacy API keys are disabled`.
- publishable 키: `apikey`만 / `apikey`+`Authorization: Bearer 같은 값` 모두 200.
- secret 키: `apikey`만(지금 Worker 방식) 200, `apikey`+`Bearer 같은 값`도 200.
- 확인 못 함: secret 키를 브라우저 요청에서 막는 조건(문서상 규칙). 개인 접근 토큰 폐기 여부는 관리 API에 목록이 없어 확인 불가(사용자가 삭제했다고 함).

## 18. 카카오 전화번호·연령대 동의항목 권한 신청 (2026-12-12, 공식 문서 확인)

출처: developers.kakao.com/docs/ko/kakaologin/prerequisite('개인정보 동의항목 추가 기능 신청', '심사 체크리스트'), /docs/ko/app-setting/app('추가 기능 신청', '개인 개발자 비즈 앱 전환'), /docs/ko/kakaologin/utilize(동의항목 목록).
- 경로: [앱] > [추가 기능 신청] → [신청 자격 확인](오너/에디터, 본인인증, 비즈 앱) → [비즈니스 정보] 심사 → [개인정보 동의항목] [신청].
- 입력: 항목별 동의 단계(필수/선택), 회원가입 링크, 개인정보 처리방침 URL, 회원가입 화면 자료(JPG·PNG·PDF 1개, 20MB, 가입→로그인→탈퇴 전체 동선, 개인정보가 보이면 즉시 반려), 항목별 수집 사유.
- 처리방침에 수집 목적·항목·필수/선택을 적어야 하고 신청 내용과 일치해야 한다. 소셜 로그인만 있는 서비스는 처리방침 기준으로 심사. 심사 영업일 3~5일, 반려 시 보완 후 재신청.
- phone_number: '카카오톡에 등록된 전화번호', '카카오계정으로 수집 후 제공' 설정 불가(카카오톡 미사용자는 못 받음). age_range: 한국 나이 기준 '14세 미만, 14세 이상, 20대…'.
- **확인 못 함**: 개인 개발자 비즈 앱(사업자 정보 없음)이 [비즈니스 정보] 심사와 전화번호 권한을 받을 수 있는지. 문서에 '비즈니스 정보가 필요한 추가 기능'이라는 말은 있으나 전화번호가 해당하는지 명시가 없다 → 콘솔 [신청 자격 확인]에서 실제로 확인.
- **Supabase 쪽 (supabase/auth `internal/api/provider/kakao.go` 확인)**: 기본 scope는 `account_email, profile_image, profile_nickname`, 추가 scope는 뒤에 붙는다. 사용자 정보는 id·닉네임·프로필 사진·이메일만 읽고 `phone_number`·`age_range`는 버린다(원본 응답을 저장하지 않음).
  → 권한을 받아도 지금 코드로는 번호가 들어오지 않는다. 로그인 직후 `session.provider_token`(DB에 저장되지 않음, Supabase가 갱신하지 않음)으로 서버(Worker 등)가 `kapi.kakao.com/v2/user/me`를 불러 번호를 확인해 저장해야 한다.
  클라이언트 `signInWithOAuth({ options: { scopes } })`가 이 추가 scope로 전달되는지는 공유 코드를 읽지 못해 **확인 못 함**(추정: 전달됨).

## 19. 처리방침 채운 값 (2026-12-19)

- 운영자 '온데이', 보호 담당 'onday 개인정보 문의 창구'(법 제30조의 '부서의 명칭과 연락처' 방식, 1인 운영에서 이 방식이 인정되는지 공식 해석은 **확인 못 함**), 연락처 onday.mail@gmail.com, 시행일 2026-12-19.
- 국외 이전 받는 자 연락처: Supabase privacy@supabase.com(supabase.com/privacy·contact-us. DPA 등 일부 문서는 privacy@supabase.io), Cloudflare dpo@cloudflare.com(cloudflare.com/privacypolicy 현재판. 권리 요청은 sar@cloudflare.com).
- 아직 빈칸: 문자 인증 업체(미사용), 만 14세 미만 가입 확인 방법(카카오 연령대 권한 승인 후 확정).

## 출처
- Supabase 개인정보 처리방침: https://supabase.com/privacy
- Cloudflare 개인정보 처리방침: https://www.cloudflare.com/privacypolicy/
- 토스 송금 딥링크 (비공식): https://github.com/nemokoala/TossMe , https://github.com/orca-svg/agent-settlement/pull/13
- 토스 QR 송금 링크 예시: https://techchat.tosspayments.com/m/1331065347226206320
- 앱인토스 정책 문의: https://techchat-apps-in-toss.toss.im/t/topic/4080
- 카카오페이 개발자 포럼 (코드송금 금액 지정 불가): https://developers.kakaopay.com/forum/t/api/448
- 카카오페이 계좌송금 앱링크 가이드 (원문 미확인): https://t1.daumcdn.net/kakaopay/static/guide/account-remittance-app-link/index.html
- App Review Guidelines 4.8: https://developer.apple.com/app-store/review/guidelines/
- Cloudflare SPA 라우팅: https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/
- Supabase Storage 업로드 한도: https://supabase.com/docs/guides/storage/uploads/file-limits
- Supabase Storage 접근 제어: https://supabase.com/docs/guides/storage/security/access-control
- Supabase 버킷 만들기: https://supabase.com/docs/guides/storage/buckets/creating-buckets
- Supabase getPublicUrl: https://supabase.com/docs/reference/javascript/storage-from-getpublicurl
- Supabase 요금: https://supabase.com/pricing
- 카카오 JS SDK 다운로드: https://developers.kakao.com/docs/latest/ko/javascript/download
- 카카오톡 공유 JavaScript: https://developers.kakao.com/docs/latest/ko/kakaotalk-share/js-link
- 카카오톡 소셜(친구 목록) FAQ: https://developers.kakao.com/docs/ko/kakaotalk-social/faq
- 카카오톡 메시지 이해하기: https://developers.kakao.com/docs/latest/ko/kakaotalk-message/common

## 9. 개인정보 처리방침 (`/privacy`, `apps/web/src/pages/PrivacyPage.tsx`) — 일부 확인

- 기재 항목 순서는 개인정보 보호법 제30조·시행령 제31조와 개인정보위 「개인정보 처리방침 작성지침」(2025.4 개정)을 따랐다.
  지침 원문 PDF는 직접 열람하지 못했고, 개정 내용(14세 미만 사항 필수화, 보유기간 산정 기준 기재 등)은 해설 자료로 확인했다 → **원문 대조 필요**.
- 국외이전 공개 항목(이전 항목·국가·시기·방법·받는 자·목적·보유기간·거부 방법)은 법 제28조의8 해설로 확인했다. 계약 이행을 위한 처리위탁·보관은 처리방침 공개로 갈음하는 근거로 적었다 → **법률 검토 필요**.
- **확인 못 함**:
  - Supabase Kakao 로그인이 기본으로 요청하는 카카오 동의항목(이메일·프로필 사진 포함 여부). 처리방침 2항의 '카카오 동의 시' 줄을 실제 동의항목에 맞춰 확정할 것.
  - Supabase, Cloudflare의 개인정보 문의 연락처(각사 DPA·개인정보 처리방침에서 확인해 채울 것).
  - 서비스 접속 기록 3개월은 통신비밀보호법(통신사실확인자료) 기준으로 적었다. 이 서비스에 보관 의무가 실제로 적용되는지 → 법률 검토.
  - 만 14세 미만 가입 차단 방법 (카카오 연령대 동의항목 사용 여부).
- [대괄호] 자리(운영자명, 보호책임자, 연락처, 시행일, Supabase 리전)는 운영자가 채운다.

## 10. 알림(푸시) — 확인 못 한 항목 (2026-12-06)

- 지금은 앱 안 알림 목록만 있다. 휴대폰 푸시는 Worker cron이 `packages/shared/src/reminders.ts`의 `computeReminders`로 그날 알림을 계산해 보내도록 붙여야 한다 (VAPID 키, push_subscriptions 사용).
- iOS Safari 웹 푸시는 홈 화면에 추가한 웹앱에서만 된다고 알려져 있음(iOS 16.4+). Apple·WebKit 공식 문서로 다시 확인 필요.
- (2026-12-07) 연동된 지인이 보낸 '받은 소식'(앱 알림함, `get_my_inbox`)도 지금은 앱을 열어야 보인다. 푸시 발송 서버가 붙으면 `notifications_sent`에 `recipient_profile_id`가 있는 새 행을 보내도록 한다.
- 음력 기일 (2026-12-07 구현): `korean-lunar-calendar` 0.4.0 (MIT, 의존성 없음, 한국천문연구원 기준 표 내장, 양력 1000-02-13 ~ 2050-12-31).
  - 확인됨: 2026 설날 2026-02-17, 2026 추석 2026-09-25, 2025 추석 2025-10-06, 2025 윤6월 1일 = 2025-07-25 와 일치 (`lunar.test.ts`).
  - 관례(추정·의견): 윤달 기일은 평달 같은 날, 없는 30일은 29일로. 집안마다 다를 수 있다.
  - 주의: 기일 기준 날짜는 '장례 일정의 날짜'다. 실제 돌아가신 날과 하루 이틀 다를 수 있다 (양력 알림도 같다).
  - 2050년 뒤 기일은 계산하지 못해 알림이 빠진다. 그 전에 라이브러리 표 갱신을 확인할 것.

## 11. 연락처 동기화(알 수도 있는 지인) — 확인 못 한 항목 (2026-12-06)

- 웹앱에서 휴대폰 주소록을 읽는 방법은 Contact Picker API(`navigator.contacts.select`)뿐인 것으로 알고 있다: 사용자가 연락처를 직접 골라야 하고, 주소록 전체를 몰래 읽을 수 없으며, Android Chrome 위주이고 iOS Safari는 지원하지 않는다고 알려져 있음.
  이 세션에서 MDN·caniuse에 접속하지 못해 **공식 문서로 확인 못 함** → 만들기 전에 확인할 것.
- 주소록의 번호를 서버로 올려 가입자와 맞춰 보는 방식은 번호 주인(제3자)의 개인정보를 그 사람 동의 없이 처리하는 것이라 개인정보 보호법상 근거 검토가 필요하다 → **법률 검토 필요**.

## 20. 계정 삭제·카카오 연결 끊기 (2026-12-22)

- 확인됨(검색 요약, 카카오 공식 JS 문서 developers.kakao.com/docs/latest/ko/kakaologin/js): `Kakao.Auth.setAccessToken(token)` 뒤 `Kakao.API.request({ url: '/v1/user/unlink' })`로 연결 끊기. 원문은 이 환경에서 열지 못해(프록시 403) 검색 요약으로 확인.
- 확인 못 함: Supabase가 OAuth 돌아온 직후 세션에 카카오 `provider_token`을 넣어 주는지(문서상 그렇다고 알려져 있음, 실제 휴대폰 시험으로 확인). 없으면 연결 끊기를 건너뛰고 카카오에서 직접 끊는 법을 안내한다.
- 확인 못 함: 탈퇴 시 unlink 호출이 카카오 정책상 '필수'인지(DevTalk 답변들은 탈퇴 = 회원 DB 삭제 + unlink로 설명). 온데이는 호출한다.
- 확인됨(스테이징): `postgres`는 `auth.users` DELETE 권한이 있다. `storage.objects`는 `protect_objects_delete` 트리거로 SQL 삭제가 막혀 사진은 Storage API로 먼저 지운다.

## 21. 카카오 비즈니스 정보 심사 반려 (2026-12-30)

- 사유(콘솔 원문): "비즈 앱에 등록된 사업자 정보가 없습니다. 사업자 정보를 추가해 주세요. [내 애플리케이션] > [비즈니스] > [사업자 정보 등록]".
- 18번의 '확인 못 함'에 대한 답: 개인 개발자 비즈 앱(사업자 정보 없음)으로는 비즈니스 정보 심사를 통과하지 못한다 → 전화번호·연령대 동의항목도 신청할 수 없다.
- 확인 못 함: 개인사업자 등록 기간·무실적 신고 의무의 정확한 내용(국세청 자료로 확인할 것).
