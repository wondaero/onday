# 온데이 (Onday)

**온데이: 마음을 기억하다** — 경조사 장부 · 모바일 청첩장

경조사에서 주고받은 돈을 자동으로 장부에 쌓는다. 내 경조사가 생기면 과거에 주고받은 사람을 골라 알리고, 받는 사람은 "이 사람과 주고받은 이력"을 바로 본다.
핵심 원칙은 **입력을 0에 가깝게** 만드는 것이다. 하객은 설치·로그인 없이 웹으로 끝까지 진행할 수 있다.

## 구조

```
onday/
├── apps/
│   ├── web/              # 하객 웹 + 주최자 PWA (React + Vite + TS) + Cloudflare Worker
│   │   ├── src/          # 프런트엔드 (pages/, components/, lib/, styles/tokens.css, sw.ts)
│   │   ├── worker/       # Worker: /api/* (하객 신고·클릭 집계) + 일일 Cron
│   │   └── wrangler.jsonc
│   └── mobile/           # 나중에 만들 네이티브 앱 (비어 있음)
├── packages/shared/      # 공통 타입, 행사 종류, 모드별 용어, 금액·전화번호 유틸, 송금 링크 정책
├── supabase/
│   ├── migrations/       # 스키마 + RLS + RPC
│   └── tests/            # RLS 스모크 테스트 (일반 Postgres에서 실행)
└── docs/verification.md  # "확인 필요" 항목 확인 결과와 결정
```

### 화면 (라우트)

| 경로 | 대상 | 내용 |
|---|---|---|
| `/` | 누구나 | 메인(서비스 소개). '하객 화면 미리 보기'는 예시 행사(`/e/demo`)로, 실제 서비스에서도 열린다 |
| `/dev/*` | 예시 | **예시 모드.** `/dev` 아래의 모든 화면은 예시 데이터로만 동작하고 저장하지 않는다(`/dev/host/ledger` 등). `/dev`는 화면별 바로가기. 서버 없는 미리보기에서는 항상, 실제 서비스에서는 `VITE_SHOW_DEV=true`일 때만 열린다. 그 밖의 주소는 실제 서비스이며, 서버가 없으면 로그인이 필요한 화면에 '준비 중'을 띄운다 |
| `/privacy` | 누구나 | 개인정보 처리방침 (초안, [대괄호] 채우고 법률 검토 필요) |
| `/e/:slug` | 하객 (QR, 비로그인 가능) | 계좌 먼저 → (선택) 보낸 기록 남기기. 기록 버튼은 송금이 아님을 두 곳에 안내. 로그인 상태로 기록하면 내 계정에 연결 |
| `/i/:token` | 알림 받는 사람 (비로그인) | 행사 정보 + 과거 이력 (조의 모드는 접어 둠) |
| `/login`, `/phone` | 주최자 | 카카오 로그인 → (선택) 전화번호 문자 인증. 번호는 남이 적은 기록과 내 계정을 잇는 열쇠라 본인 확인이 필요 |
| `/me/claim` | 가입한 하객 | 이 기기에서 보낸 신고를 내 장부에 연결 |
| `/me/links` | 가입한 사람 | '번호로 서로 찾기' 켜기/끄기 + 나를 장부에 적어 둔 분(둘 다 켰을 때만) → 사람별로 이어지기 / 모르는 분 |
| `/host` | 주최자 | 행사 목록 |
| `/host/events/new` | 주최자 | 행사 등록 (측별 계좌·송금 링크) |
| `/host/events/:id` | 주최자 | 하객 링크 + 측별 QR (인쇄용 PNG 저장), 대표 사진 1장 + 감사 인사 (행사 뒤 하객 페이지 맨 위에 표시) |
| `/host/events/:id/edit` | 주최자 | 행사 수정. 구성원 모두 행사 정보·모든 계좌 수정. 계좌 삭제·관리자 넘기기는 그 계좌 관리자만 |
| `/host/join/:token` | 공동 관리자 | 최초 등록자가 보낸 초대 링크 → 참여 (같은 결혼식 중복 등록 방지) |
| `/host/events/:id/reconcile` | 주최자 | 대조: ✅ 확인 / ⚠ 미확인 / ❓ 신고 없이 입금(직접 추가) |
| `/host/events/:id/notify` | 주최자 | 알릴 사람 고르기 → 미리보기·인원 확인 → 공유 링크 |
| `/host/ledger` | 주최자 | 장부. 온데이를 안 쓴 행사도 직접 기록 (`?new=1`): 이름은 장부에서 골라 같은 사람이 갈라지지 않게, 같은 이름이면 관계로 구분 |
| (장부 상단) | 주최자 | 엑셀(.xlsx) 내려받기 · 빈 양식 · 올리기(.xlsx, CSV UTF-8/EUC-KR 자동 판별). 머리글 이름·구분(냄/받음)·날짜 형식을 너그럽게 읽고, 미리보기 후 저장. 이미 있는 기록(구분·이름·금액·날짜 같음)은 건너뜀 |
| (대시보드·달력 상단) | 주최자 | 다녀온 곳: 달력 "갈 곳"이 지나면 "얼마 하셨어요?" → 금액만 넣으면 장부 기록 (`record_calendar_gift`) |
| `/host (달력, 첫 화면)` | 주최자 | 달력: 내 행사 · 갈 곳(받은 알림 저장, 직접 입력) · 장부 기록 |
| `/host/install` | 주최자 | 기기별 설치 안내 (iOS 홈 화면 추가) + 알림 켜기 |

### 축하 / 조의 모드

- `<html data-mode="celebration|condolence">` 속성을 바꾸면 `styles/tokens.css`의 색 변수가 통째로 바뀐다. 화면에서는 `useEventMode(mode)` 훅으로 적용한다.
- 모드별 용어(축의금↔조의금, 하객↔조문객 등)는 `packages/shared/src/terms.ts`의 `TERMS`에서만 가져온다.
- 조의 모드에서는 회색 톤만 쓰고, 상태 아이콘 대신 글자로 표시한다. 브랜드는 하단에 작게 표시하고, 화환 버튼 같은 상업 요소는 두지 않는다.

## 로컬 실행

필요한 것: Node 22+, pnpm 10 (`corepack enable`).

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local       # Supabase 값 채우기
pnpm dev                                          # http://localhost:5173 (프런트만)
```

- Supabase 값이 없어도 화면 뼈대는 뜬다. 상단에 "Supabase 미연결" 안내가 표시된다.
- `/api/*`(하객 신고)까지 확인하려면 Worker와 함께 실행한다.

```bash
cp apps/web/.dev.vars.example apps/web/.dev.vars  # Worker 비밀값
pnpm --filter @onday/web preview                  # 빌드 후 wrangler dev (http://localhost:8787)
```

검사:

```bash
pnpm typecheck
pnpm test
PGHOST=/tmp PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh   # 마이그레이션 + RLS 스모크 테스트
```

## Supabase 설정

1. 프로젝트를 만든다 (무료 플랜).
2. 마이그레이션을 적용한다. 다음 둘 중 하나를 쓴다.
   - Supabase CLI: `supabase link --project-ref <ref>` 후 `supabase db push`
   - 대시보드 SQL Editor에서 `supabase/migrations/*.sql`을 순서대로 실행
3. Auth → Providers → **Kakao**를 켜고, 카카오 개발자 콘솔의 REST API 키와 Client Secret을 넣는다. Redirect URI는 Supabase가 안내하는 콜백 주소를 카카오 콘솔에 등록한다.
   - 이메일 동의항목이 필요한지는 확인이 필요하다 (`docs/verification.md` §6).
4. Auth → Providers → **Phone**을 켜고 SMS 공급자(또는 Send SMS Hook)를 설정한다. 전화번호 인증 화면이 이 설정에 의존한다.
5. Auth → URL Configuration에 사이트 URL과 Redirect URL(`https://<도메인>/**`, `http://localhost:5173/**`)을 추가한다.

보안 구조:
- 모든 테이블에 RLS가 걸려 있다.
- 하객 신고는 브라우저 → Worker(`/api/guest/contributions`) → `submit_contribution()` RPC 순서로 들어간다. 이 RPC는 service_role 전용이다. IP는 솔트를 섞은 해시로만 저장하며, 같은 IP는 10분에 10건, 하루에 50건으로 제한한다.
- 하객 공개 페이지는 `get_public_event(slug)`, 받는 사람 화면은 `get_invitation(token)`으로 필요한 필드만 받는다.
- 공동 관리: 수정은 구성원 모두, 돈 데이터(받은 내역·대조·장부·보낸 알림)는 **계좌 관리자만** 본다. 최초 등록자도 남의 계좌 내역은 못 본다. 관리자 넘기기는 현재 관리자만 할 수 있고, 남의 계좌를 가져오는 것은 트리거가 막는다.
- **번호로 서로 찾기 (양쪽 동의 + 본인 허락):** 프로필의 '번호로 서로 찾기'(`phone_matching`, 기본 꺼짐, 번호 인증 직후 직접 고름)를 **장부 주인과 번호 주인이 모두 켰을 때만** 연결 요청이 생긴다. 한쪽이라도 끄면 요청이 없으므로 서로 가입 여부를 알 수 없다. 요청에는 상대가 정한 이름만 보이고(건수·금액·행사 비공개), 받은 사람이 사람별로 이어지기/모르는 분을 고른다(`/me/links`). 허락 전에는 장부 주인에게 아무것도 드러나지 않는다(요청 표는 주인이 읽을 수 없다). 끄면 대기 요청은 지우고, 이어진 연결은 사람별로 끊을 수 있다. 번호를 고치면 연결이 풀린다.
- **행사 단위 합계 금지:** 받은 금액·인원은 어떤 화면에서도 행사 전체로 합쳐 보여 주지 않는다. "전체 − 내 것 = 상대 측" 계산으로 상대 측 내역이 드러나기 때문이다. 집계는 계좌(관리자) 단위로만 낸다. 인원 합계가 꼭 필요해지면 양쪽 관리자가 모두 동의했을 때만 보여 준다.
- 대조 상태 변경은 `set_contribution_status()`로만 할 수 있다 (컬럼 권한으로 직접 수정을 막았다). 확인하면 주최 측 장부(받음)에 자동 반영되고, 되돌리면 그 기록만 삭제된다. 하객 장부(냄)는 확인을 기다리지 않고 하객이 로그인해 남기거나 가입해 가져갈 때 바로 생기며, 확인을 되돌려도 지우지 않는다.

## 환경 변수

| 이름 | 위치 | 설명 |
|---|---|---|
| `VITE_SUPABASE_URL` | `apps/web/.env.local` / 빌드 환경 | Supabase 프로젝트 URL |
| `VITE_SUPABASE_ANON_KEY` | 〃 | publishable 키(`sb_publishable_…`, 예전 anon 키 대신). RLS를 전제로 공개되어도 되는 키 |
| `VITE_SITE_ORIGIN` | 〃 | 링크 미리보기 이미지의 절대 주소용 (예: `https://onday.example`). 없으면 미리보기 이미지가 빠진다 |
| `VITE_KAKAO_JS_KEY` | 〃 | 카카오톡 공유용 JavaScript 키 (공개돼도 되는 키). 카카오 콘솔 [플랫폼 > Web]에 배포 도메인 등록 필요 |
| `VITE_KAKAO_SDK_INTEGRITY` | 〃 | 카카오 JS SDK의 integrity(SRI) 값. 공식 다운로드 페이지에서 그 버전 값을 복사. 키와 이 값이 둘 다 있어야 공유 버튼이 보인다 |
| `VITE_KAKAO_SDK_VERSION` | 〃 | 선택. 기본 `2.8.3` |
| `VITE_REQUIRE_PHONE` | 〃 | `true`면 전화번호 문자 인증을 마쳐야 주최자 화면에 들어간다. 기본은 선택 (문자 공급자 없이도 카카오 로그인만으로 사용) |
| `VITE_VAPID_PUBLIC_KEY` | 〃 | 웹 푸시 공개키 (선택, 푸시 발송 구현 시) |
| `SUPABASE_URL` | Worker (`wrangler.jsonc` vars 또는 secret) | Worker가 RPC를 호출할 주소 |
| `SUPABASE_SECRET_KEY` | Worker **secret** | 하객 신고 RPC 호출용 비밀 키(`sb_secret_…`, 예전 service_role 대신). 절대 프런트에 넣지 않는다 |
| `IP_HASH_SALT` | Worker **secret** | 요청 횟수 제한용 IP 해시 솔트 (임의 문자열) |

`VITE_*` 값은 **빌드할 때** 번들에 박히므로, 배포 환경의 빌드 변수로 넣어야 한다.

## 배포 (Cloudflare Workers, 정적 자산 포함)

`wrangler.jsonc`의 주요 설정:
- `dist`를 정적 자산으로 서빙하고, 매칭되는 파일이 없으면 `index.html`을 돌려준다 (SPA).
- `/api/*`만 Worker 코드를 먼저 거친다.
- 매일 UTC 03:17에 Cron으로 Supabase `ping()`을 호출한다 (무료 플랜 일시정지 방지).

최초 1회 (로컬에서 직접 배포):

```bash
cd apps/web
pnpm exec wrangler login
pnpm exec wrangler secret put SUPABASE_SECRET_KEY
pnpm exec wrangler secret put IP_HASH_SALT
# wrangler.jsonc 의 vars.SUPABASE_URL 을 채우거나 secret 으로 넣는다
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... pnpm run deploy   # `pnpm deploy`는 pnpm 내장 명령이라 run을 붙인다
```

GitHub 연결 자동 배포 (Cloudflare 대시보드 → Workers & Pages → 저장소 가져오기):
- Root directory: `apps/web`
- Build command: `pnpm install --frozen-lockfile && pnpm run build:cf` (`build:cf`가 공개 값(Supabase 주소·publishable 키·카카오 JS 키)을 넣는다. 비밀값은 넣지 않는다)
- Deploy command: `pnpm exec wrangler deploy`
- 빌드 변수: `VITE_SITE_ORIGIN`(배포 주소, 링크 미리보기 이미지용)만. Worker 이름은 `wrangler.jsonc`의 `name`(`onday`)과 같아야 빌드가 된다(Cloudflare 문서)
- Worker 비밀값(Settings → Variables and Secrets): `SUPABASE_SECRET_KEY`(`sb_secret_…`), `IP_HASH_SALT`. `SUPABASE_URL`은 `wrangler.jsonc`에 있다
- 대시보드 메뉴 이름과 필드 이름은 바뀔 수 있다. 연결할 때 Cloudflare 문서(Workers Builds)를 기준으로 맞출 것.

## 미리보기 (GitHub Pages)

`main`에 push하면 `.github/workflows/pages.yml`이 https://wondaero.github.io/onday/ 에 정적 미리보기를 올린다.
- Worker(`/api`)는 없으므로 하객 "보냈어요"는 저장되지 않는다 (`VITE_STATIC_PREVIEW=true`).
- Supabase가 연결되지 않은 상태에서는 예시 화면(`/e/demo`, `/e/demo-funeral`, `/i/demo`, `/i/demo-funeral`)만 동작한다.
- Supabase를 붙이려면 저장소 Settings → Secrets and variables → Actions → **Variables**에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 넣는다.
- GitHub Pages는 무료 플랜에서 **공개 저장소**에만 제공된다. 저장소를 비공개로 바꾸면 미리보기가 멈춘다.

## 송금 버튼 정책 (요약)

자세한 근거는 [`docs/verification.md`](docs/verification.md)에 있다.
- 토스와 카카오페이는 **주최자가 직접 만든 본인 송금 링크**를 붙여 넣는 방식이다. 금액을 미리 채우는 공식 스펙을 확인하지 못했다.
- 일반 은행은 **계좌번호 복사**만 제공한다.
- 앱 내 직접 이체는 하지 않는다.

## MVP 진행 상황

- [x] 모노레포, PWA(manifest + 서비스 워커), 디자인 토큰, 축하/조의 테마
- [x] Cloudflare Workers 설정 (SPA, /api, Cron)
- [x] Supabase 스키마, RLS, RPC 초안 + 스모크 테스트
- [x] 화면 뼈대: 하객, 받는 사람, 주최자 대시보드, 행사 등록, QR, 대조, 장부, 명단 선택, 설치 안내
- [ ] 실제 Supabase 프로젝트 연결 및 카카오, SMS 설정
- [ ] 주최자 웹 푸시 발송 (Worker에서 VAPID 서명, `push_subscriptions` 사용) — 구독 저장과 수신까지만 구현됨
- [ ] 개인정보 수집·이용 동의 화면 ("다음 경조사 때 이력 확인용" 목적 명시)
- [ ] 정식 아이콘, 로고 (현재 `scripts/make-icons.mjs`로 만든 임시 아이콘)
