# 서버 설정 (Supabase)

Trail Studio는 로그인과 계정 데이터(계획·설정·즐겨찾기·최근 본 산) 저장에 [Supabase](https://supabase.com)를 쓴다. 설정이 없거나 잘못되면 앱은 지도 대신 설정 안내 화면을 보여 준다. 이 문서는 처음 한 번 해야 하는 서버 준비 절차를 적는다.

> Supabase 대시보드는 자주 바뀐다. 아래 메뉴 이름은 작성 시점 기준이며 버전에 따라 이름이나 위치가 다를 수 있다.

## 1. 프로젝트 만들기

1. Supabase에 로그인해 새 프로젝트를 만든다. 리전은 사용자와 가까운 곳(예: 서울 `ap-northeast-2`)을 고른다.
2. 프로젝트가 준비되면 프로젝트 설정의 API 화면(버전에 따라 "Project Settings → API" 또는 "API Keys"·"Data API" 등으로 나뉘어 있을 수 있음)에서 두 값을 확인한다.
   - **Project URL** — `https://<프로젝트 ref>.supabase.co` 형태
   - **공개용 키** — `anon` 키 또는 `publishable` 키(`sb_publishable_...`)

> **경고: `service_role` 키(또는 `secret` 키, `sb_secret_...`)는 절대 앱이나 `.env.local`에 넣지 않는다.** 이 키는 RLS를 무시하고 모든 사용자의 데이터에 접근할 수 있다. 데스크탑 앱과 웹 번들은 사용자 손에 그대로 전달되므로 그 안의 값은 공개된 것으로 봐야 한다. 실수로 넣었거나 노출됐다면 대시보드에서 즉시 키를 재발급(rotate)한다. 앱은 `sb_secret_` 키와 `role`이 `anon`이 아닌 JWT 키를 감지하면 실행하지 않고 설정 안내 화면에서 거부한다(빌드의 CSP에도 넣지 않는다). `VITE_*` 값은 번들에 그대로 들어가므로, 이런 키가 환경 변수에 있으면 `npm run build`·`npm run build:web`·dev 서버가 키 값 없이 안내 문구만 남기고 **실패**한다.

## 2. 데이터베이스 마이그레이션 적용

기본 스키마는 `supabase/migrations/0001_Init.sql`이다. 테이블 4개(`plans`, `user_settings`, `favorite_mountains`, `recent_mountains`), RLS 정책, 크기 check 제약, 계정당 개수 제한 트리거(계획·즐겨찾기는 거부, 최근 본 산은 초과분 정리)를 만든다. 여러 번 실행해도 결과가 같도록 작성돼 있다.

마이그레이션은 파일 번호 순서대로 적용한다.

1. `0001_Init.sql` — 기본 스키마 (위)
2. `0002_Subscription.sql` — 구독 결제 (9절)
3. `0003_BetaAccess.sql` — 베타 기간 전체 개방 설정과 계획 한도 재정의 (9.11)
4. `0004_FieldReports.sql` — 등산로 현장 제보 테이블·조회 함수 (11절)
5. `0005_PlanShares.sql` — 계획 공유(링크)·수정 권한 테이블·함수 (13절, 0001~0003 뒤)

앞 번호 파일을 다시 실행하면 뒤 번호 파일이 바꾼 계획 한도 함수·트리거가 되돌아가므로, 그 뒤 번호 파일도 차례로 다시 실행한다.

- [ ] 0001을 다시 실행했으면 0002와 0003도 차례로 다시 실행
- [ ] 0002를 다시 실행했으면 0003도 다시 실행
- [ ] 0005는 0001~0003의 `plans`·`ridgeline_is_subscriber`·`ridgeline_is_beta_open`을 쓴다 — 그 뒤에 적용한다(0001을 다시 실행해도 0005의 테이블·함수는 그대로다)

둘 중 한 가지 방법으로 적용한다.

### 방법 A — 대시보드 SQL Editor

1. 대시보드 왼쪽 메뉴의 **SQL Editor**를 연다.
2. 새 쿼리를 만들고 `supabase/migrations/0001_Init.sql` 내용을 전부 붙여 넣은 뒤 실행(Run)한다. `0002_Subscription.sql`, `0003_BetaAccess.sql`, `0004_FieldReports.sql`, `0005_PlanShares.sql`도 같은 방법으로 차례로 실행한다.
3. **Table Editor**(또는 Database → Tables)에서 0001 적용 후 테이블 4개가 생기고 각 테이블에 RLS가 켜져 있는지 확인한다. 이후 마이그레이션이 더하는 테이블(예: 0004의 `field_reports`)은 각 절의 확인 항목을 따른다.

### 방법 B — Supabase CLI

```bash
npx supabase login
npx supabase link --project-ref <프로젝트 ref>
npx supabase db push
```

`db push`는 `supabase/migrations/` 아래의 아직 적용되지 않은 마이그레이션을 원격 DB에 적용한다. CLI 버전에 따라 `supabase/config.toml`이 필요하다고 안내하면 `npx supabase init`을 먼저 실행한다(이미 있는 `migrations` 폴더는 그대로 둔다).

### 적용 결과 확인

- 계정당 개수 제한: 계획 200개, 즐겨찾기 100개, 최근 본 산 20개. 계획·즐겨찾기는 넘기면 서버가 `RIDGELINE_LIMIT_EXCEEDED` 오류를 낸다. 최근 본 산은 거부하지 않고, 새 행이 들어오면 서버 트리거가 그 계정의 오래된 초과분(`viewed_at` 기준)을 지운다. `viewed_at`은 기기 시각이 아니라 서버 트리거가 `now()`로 정한다.
- 크기 제한: 계획 `data` 4 MB, 설정 `data` 16 KB, 산 `mountain` 4 KB.
- `anon` 역할에는 권한이 없다. 로그인한 사용자만 자기 행을 읽고 쓸 수 있다.

## 3. 로그인 공급자(OAuth) 등록

대시보드의 **Authentication → Providers**(버전에 따라 "Sign In / Providers" 등으로 표시될 수 있음)에서 쓸 공급자를 켠다. 기본은 Google과 Kakao이며, 앱에 보일 버튼은 `VITE_AUTH_PROVIDERS`로 고른다.

각 공급자 설정 화면에는 Supabase가 정한 **Callback URL**(`https://<프로젝트 ref>.supabase.co/auth/v1/callback`)이 표시된다. 이 값을 각 공급자 콘솔의 리디렉션 URI에 등록한다.

### Google

1. Google Cloud Console에서 OAuth 동의 화면을 구성하고, **사용자 인증 정보 → OAuth 클라이언트 ID**(유형: 웹 애플리케이션)를 만든다.
2. "승인된 리디렉션 URI"에 위의 Supabase Callback URL을 넣는다.
3. 발급된 클라이언트 ID·클라이언트 보안 비밀을 Supabase의 Google 공급자 설정에 넣고 켠다.

### Kakao

1. Kakao Developers에서 애플리케이션을 만들고 **카카오 로그인**을 활성화한다.
2. 카카오 로그인의 Redirect URI에 위의 Supabase Callback URL을 넣는다.
3. 동의 항목에서 Supabase가 요구하는 항목(닉네임·프로필 사진·이메일 등, 버전에 따라 다를 수 있음)을 설정한다.
4. REST API 키를 Client ID로, 보안 메뉴에서 발급한 Client Secret 코드를 Client Secret으로 Supabase의 Kakao 공급자 설정에 넣고 켠다.

### GitHub (선택)

1. GitHub **Settings → Developer settings → OAuth Apps**에서 앱을 만들고 Authorization callback URL에 Supabase Callback URL을 넣는다.
2. Client ID·Client Secret을 Supabase의 GitHub 공급자 설정에 넣고 켠다.
3. `.env.local`의 `VITE_AUTH_PROVIDERS`에 `github`를 추가한다.

## 4. Redirect URL 허용 목록

로그인 후 Supabase가 앱으로 돌려보낼 수 있는 주소를 등록한다. 대시보드의 **Authentication → URL Configuration**(버전에 따라 위치가 다를 수 있음)에서 **Redirect URLs**에 다음을 추가한다.

| 용도 | 값 |
| --- | --- |
| 데스크탑 앱 (루프백 수신) | `http://127.0.0.1:47821/auth/callback` |
| 모바일 앱 (딥링크, `docs/MobileSpec.md` 11.4) | `trailstudio://auth/callback` |
| 웹 로컬 개발 | `https://localhost:5183/` (dev 서버 주소·포트에 맞춘다) |
| 웹 배포 | 배포 주소, 예: `https://trail-studio.example.com/` |

- 웹은 현재 페이지(origin + 경로)를 redirect URL로 쓴다. 앱은 사이트 루트(`/`)에 있으므로(F21 — 소개 페이지는 `/about/`) **`<사이트>/`를 끝 슬래시까지 그대로** 등록한다. 앱을 하위 경로에 배포했다면 그 경로까지 포함해 등록한다.
- 앱을 잠깐 `/app/`에 두었을 때 등록한 `<사이트>/app/`은 남겨 두어도 무해하다(웹은 다시 `<사이트>/`로 돌아온다). `/app/…`으로 오는 예전 주소는 `vercel.json`이 쿼리를 유지한 채 `/…`로 넘긴다.
- **Site URL**에는 대표 웹 주소(없으면 로컬 개발 주소)를 넣는다.

## 5. `.env.local` 작성

저장소 루트의 `.env.example`을 복사해 `.env.local`을 만들고 값을 채운다. `.env.local`은 `.gitignore`에 들어 있어 커밋되지 않는다.

```bash
cp .env.example .env.local
```

```dotenv
VITE_SUPABASE_URL=https://<프로젝트 ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon 또는 publishable 키>
VITE_AUTH_PROVIDERS=google,kakao
```

- `VITE_SUPABASE_URL` — `https://` origin만 쓴다(경로·쿼리·사용자 정보가 붙으면 거부). 로컬 Supabase(`npx supabase start`)를 쓸 때만 `http://127.0.0.1:54321`·`http://localhost:54321`처럼 http를 허용한다.
- `VITE_SUPABASE_ANON_KEY` — 공개용 키(anon 또는 publishable)만. 공백 없이 20–4096자. service_role·secret 키를 넣으면 빌드와 dev 서버가 실패한다.
- `VITE_AUTH_PROVIDERS` — 쉼표로 구분, 허용값 `google`·`kakao`·`github`·`apple`. 비워 두거나 알 수 없는 값만 있으면 `google,kakao`.

데스크탑(main·renderer)·웹·모바일 앱이 같은 변수를 읽는다. 값을 바꾼 뒤에는 dev 서버를 다시 띄우거나 다시 빌드한다(빌드 시점에 번들과 CSP에 들어간다).

## 6. 동작 확인

1. 앱을 실행하면 로그인 화면이 보이고, 설정한 공급자마다 버튼이 하나씩 있다(설정 안내 화면이 보이면 5절을 다시 확인한다).
2. 데스크탑은 버튼을 누르면 시스템 브라우저가 열리고 "브라우저에서 로그인을 마치면 자동으로 돌아옵니다" 안내가 보인다. 로그인을 마치면 브라우저에 "앱으로 돌아가세요" 페이지가 뜨고 앱이 본 화면으로 바뀐다. 웹은 공급자 페이지로 이동했다가 돌아오며, 주소의 `code` 쿼리는 자동으로 지워진다.
3. 계획을 저장한 뒤 Table Editor의 `plans`에 행이 생기는지, 레이어를 바꾸고 1.5초쯤 지나면 `user_settings`가 갱신되는지 확인한다.
4. 이전 버전에서 기기에 저장해 둔 계획이 있으면 로그인 후 탐색 패널 위에 "기기에 저장된 계획 N개를 계정으로 가져오기" 배너가 한 번 뜬다. 가져오기·닫기 중 하나를 고르면 그 계정에서는 다시 묻지 않는다(기기 쪽 계획은 지우지 않는다).
5. 타이틀바 오른쪽 계정 메뉴의 로그아웃을 누르면 로그인 화면으로 돌아간다.

## 7. 문제 해결

- **설정 안내 화면이 계속 보인다** — 변수 이름(`VITE_` 접두사), URL 형식(https, 경로 없음), 키에 공백·줄바꿈이 섞였는지 확인한다.
- **로그인 후 "redirect URL이 허용되지 않음" 류 오류** — 4절의 Redirect URLs에 실제 주소(포트·끝 슬래시 포함)가 들어 있는지 확인한다.
- **데스크탑에서 로그인 창이 돌아오지 않는다** — 포트 `47821`을 다른 프로그램이 쓰고 있지 않은지 확인한다. 로그인 대기는 3분 뒤 자동으로 끝난다.
- **저장 시 개수 초과 안내** — 계정당 한도(계획 200·즐겨찾기 100)에 닿았다. 기존 항목을 지운 뒤 다시 저장한다.
- **"로그인이 만료되었습니다" 안내와 함께 로그인 화면으로 돌아온다** — refresh token이 폐기됐거나(다른 곳에서 로그아웃 등) 서버가 요청을 인증 실패로 거절했다. 다시 로그인한다. 계속되면 Authentication 설정의 세션 시간 제한을 확인한다.
- **"서버 권한 설정을 확인해 주세요" 안내** — 로그인은 됐지만 서버가 권한 부족(403·`42501`)으로 요청을 거절했다. 로그아웃되지 않는다. 대개 마이그레이션(`supabase/migrations/0001_Init.sql`)을 적용하지 않았거나, `authenticated` 역할의 테이블 권한(grant)·RLS 정책이 빠진 경우다. 2절 순서대로 마이그레이션을 다시 적용한다(SQL Editor에서 파일 전체를 실행해도 된다 — 여러 번 실행해도 같은 결과).
- **빌드·dev 서버가 "VITE_SUPABASE_ANON_KEY 에 service_role/secret 키가 들어 있습니다"로 실패한다** — `.env.local`(또는 환경 변수)의 키를 anon/publishable 키로 바꾼다. 그 키가 커밋·배포 등으로 노출됐다면 대시보드에서 재발급한다.
- **"로그인을 마치지 못했습니다"** — 인가 코드를 세션으로 바꾸지 못했다. 같은 브라우저(웹)·같은 앱(데스크탑)에서 로그인을 시작하고 끝냈는지, 로그인 도중 다른 로그인 버튼을 다시 누르지 않았는지 확인한다(PKCE verifier는 로그인을 시작한 곳에만 있다).
- **"로그인 모듈을 불러오지 못했습니다"** — Supabase 클라이언트 청크를 불러오지 못했다. 웹이라면 배포 파일이 모두 올라갔는지, 데스크탑이라면 다시 빌드했는지 확인한다.

## 8. 프로덕션 배포

환경 변수(`VITE_*`)는 빌드할 때 로컬 `.env.local`에서 번들에 들어간다. 배포 서비스(Vercel)에는 환경 변수를 넣지 않고, 배포 전에 `.env.local`이 운영용 값인지 확인한다.

### 웹 (Vercel)

1. Vercel CLI를 설치하고 로그인한다(`npm i -g vercel`, `vercel login`). 처음 배포할 때 CLI가 프로젝트 연결을 물어보면 새 프로젝트로 만든다.
2. 배포한다.

   ```bash
   npm run deploy:web   # = npm run build:web && (등산로 타일 확인) && vercel deploy dist-web --prod
   ```

   - 등산로 타일(`dist-web/trail-tiles/v1/`)의 매니페스트가 없거나 형식이 틀리거나 매니페스트의 칸 파일이 하나라도 없으면 배포하지 않고 멈춘다. 처음이면 10절 순서대로 타일을 먼저 만든다.
   - `dist-web/`를 그대로 올리는 정적 배포다. Vercel의 빌드 단계는 쓰지 않는다.
   - 사이트 루트(`dist-web/index.html`, `https://<배포 주소>/`)는 웹 앱, 소개 페이지는 `dist-web/about/index.html`(`https://<배포 주소>/about/`)이다(F21). 두 HTML 모두 CSP·공유 미리보기 태그가 들어간다. 소개 페이지 이미지는 `src/web/public/landing/*.webp`(빌드 시 `dist-web/landing/`)이다.
   - `dist-web/vercel.json`(원본 `src/web/public/vercel.json`)이 보안 헤더(`X-Content-Type-Options`·`Referrer-Policy`·`X-Frame-Options`·`Strict-Transport-Security`)와 캐시(`assets/` 1년 immutable, `/`·`/index.html`·`/about/`·`/about/index.html` no-cache)를 설정한다. CSP는 각 HTML의 meta 태그가 담당한다.
   - 예전 주소 호환: 앱을 잠깐 두었던 `/app`·`/app/`·`/app/…`(구독 화면 `/app/?subscribe=1`, 결제·로그인 복귀 쿼리 포함)으로 오면 `vercel.json` `redirects`의 규칙 하나(`/app/:path(.*)` → `/:path`)가 쿼리를 유지한 채 `/`·`/…`로 308(영구) 넘긴다. Vercel은 `trailingSlash`를 `redirects`보다 먼저 적용하므로 끝 슬래시 없는 `/app`은 `/app/`을 거쳐 `/`로 두 번 넘어간다. 끝 슬래시 없는 `/about`은 `trailingSlash: true`가 `/about/`으로 308 넘긴다.
   - 옛 기본 주소 넘기기(F23): host가 `ridgeline-beige-chi.vercel.app`인 요청은 `vercel.json` `redirects` 맨 앞의 host 조건 규칙 두 개(`has: [{ type: 'host', value: 'ridgeline-beige-chi\\.vercel\\.app' }]` — Vercel은 `value`를 정규식으로 보므로 점을 이스케이프한다)가 같은 경로·쿼리를 유지한 채 `https://trail-studio.vercel.app/…`로 308 넘긴다. 옛 주소의 `/app/…`은 새 주소의 `/…`로 바로 간다(`/app/?subscribe=1` → `https://trail-studio.vercel.app/?subscribe=1`). 새 주소·미리보기 배포 주소로 온 요청에는 걸리지 않는다. 절차는 12절.
   - 개인정보처리방침은 `https://<배포 주소>/Privacy.html`로 열린다.
   - 공유 미리보기(F20): 앱(`index.html`)과 소개 페이지(`about/index.html`)에 OG·Twitter 태그가 들어간다(`canonical`·`og:url`은 각각 `/`·`/about/`). `og:url`·`og:image`·`canonical`은 절대 주소라 `.env.local`의 `VITE_PUBLIC_SITE_URL`(https 배포 주소)로 만든다. 값이 없거나 잘못되면 빌드가 경고를 내고 그 태그만 빠진다. 미리보기 이미지는 `https://<배포 주소>/OgImage.png`이며, 바꾸려면 `build/OgImage.html`을 고친 뒤 `npm run og-image`로 `src/web/public/OgImage.png`·`Icon-180.png`·`Icon-32.png`를 다시 만든다(이 파일들은 이름에 해시가 없어 캐시를 길게 두지 않는다).
   - 카카오톡은 스크랩 결과를 캐시한다. 배포 후 미리보기가 바뀌지 않으면 카카오 개발자 도구 [공유 디버거](https://developers.kakao.com/tool/debugger/sharing)에 배포 주소를 넣고 **캐시 초기화**를 누른 뒤 다시 공유한다.
3. 배포 주소(예: `https://ridgeline.example.app/`)를 Supabase **Authentication → URL Configuration**에 넣는다.
   - **Redirect URLs**에 배포 주소를 끝 슬래시까지 그대로 추가한다(웹 앱은 사이트 루트로 돌아온다. 4절 참고).
   - **Site URL**을 배포 주소로 바꾼다.
4. 데스크탑 로그인 화면에 처리방침 링크를 보이려면 `.env.local`에 `VITE_PUBLIC_SITE_URL=https://<배포 주소>`(사이트 루트)를 넣고 데스크탑을 다시 빌드한다(없으면 데스크탑에서는 링크를 숨긴다). 데스크탑의 "구독하기"는 이 값으로 `https://<배포 주소>/?subscribe=1`을 연다.

### Google OAuth 앱 게시

Google Cloud Console의 OAuth 동의 화면이 "테스트" 상태면 등록한 테스트 사용자만 로그인할 수 있다. 일반 사용자에게 열려면 다음을 채운 뒤 **앱 게시(프로덕션으로 푸시)** 한다.

- 앱 홈페이지: 배포 주소(예: `https://ridgeline.example.app/`)
- 개인정보처리방침 링크: `https://<배포 주소>/Privacy.html`
- 승인된 도메인: 배포 도메인과 Supabase 프로젝트 도메인(`<프로젝트 ref>.supabase.co`)

기본 범위(이메일·프로필·openid)만 쓰면 보통 별도 심사 없이 게시되지만, Google 정책에 따라 브랜드 확인을 요구할 수 있다. Kakao도 서비스 도메인(배포 주소)을 앱 설정의 플랫폼(Web)에 등록한다.

### 데스크탑 (macOS DMG)

```bash
npm run dist:mac   # = electron-vite build && electron-builder --mac
```

- 결과: `release/Trail Studio-<버전>-arm64.dmg`(Apple Silicon), `release/Trail Studio-<버전>-x64.dmg`(Intel). 설정은 `electron-builder.yml`.
- 앱 아이콘을 바꾸려면 `build/Icon.svg`를 고친 뒤 `npm run icon`으로 `build/Icon.png`·`build/Icon.icns`를 다시 만든다.
- 패키지에는 `out/`과 `package.json`만 들어간다. `.env.local`은 들어가지 않으며 서버 설정은 빌드 시 번들에 박힌다.

**서명 없는 앱 처음 열기** — Developer ID 서명·공증을 하지 않으므로 처음 열 때 macOS가 "확인되지 않은 개발자" 경고로 막는다.

1. DMG를 열고 `Trail Studio.app`을 응용 프로그램 폴더로 끈다.
2. Finder에서 앱을 **우클릭(Control-클릭) → 열기** → 경고 창에서 **열기**를 누른다.
3. 열기 버튼이 없으면(macOS 15 이상) 한 번 실행을 시도한 뒤 **시스템 설정 → 개인정보 보호 및 보안**의 "Trail Studio이(가) 차단되었습니다" 옆 **그래도 열기**를 누르고 암호로 확인한다.
4. "손상되었기 때문에 열 수 없습니다"가 뜨면(서명이 없는 Apple Silicon 앱을 내려받았을 때) 터미널에서 격리 속성을 지운 뒤 다시 연다: `xattr -dr com.apple.quarantine /Applications/Trail Studio.app`.

한 번 허용하면 이후에는 그냥 열린다.

### 데스크탑 (Windows 설치 파일)

```bash
npm run dist:win   # = electron-vite build && electron-builder --win
```

- 결과: `release/Trail Studio-Setup-<버전>-x64.exe`(NSIS 설치 마법사, 64비트). macOS에서도 Wine 없이 만들 수 있다. 설정은 `electron-builder.yml`의 `win`·`nsis`.
- 사용자 단위 설치라 관리자 권한이 필요 없고, 설치 폴더를 고를 수 있으며 바탕화면·시작 메뉴 바로가기를 만든다. 제거는 Windows 설정 → 앱에서 한다.
- 아이콘은 `build/Icon.png`(1024px)에서 만든다.

**서명 없는 설치 파일 처음 실행하기** — 코드 서명 인증서가 없으므로 Windows SmartScreen이 "Windows의 PC 보호" 창으로 막는다. **추가 정보 → 실행**을 누르면 설치가 진행된다.

## 9. 구독 결제 (포트원 V2 자동결제)

Trail Studio Plus 구독(스펙 F14)은 포트원(PortOne) V2로 카드 자동결제(빌링키)를 연동한다. 결제사(PG)는 포트원 관리자 콘솔의 **채널**로 정하므로 코드는 특정 결제사에 묶이지 않는다. 포트원은 정기 청구를 대신 해 주지 않으므로(빌링키로 그때그때 결제), 갱신 청구는 Supabase Edge Function(`billing-renew`)을 pg_cron이 한 시간마다 불러서 한다. 서버 쪽 구성은 다음과 같다.

| 구성 | 위치 |
| --- | --- |
| DB 스키마 (구독·결제·결제 고객, 계획 한도 3/200, service_role 전용 RPC) | `supabase/migrations/0002_Subscription.sql` |
| 베타 기간 전체 개방 설정 (`app_settings`, 계획 한도에 베타 반영) | `supabase/migrations/0003_BetaAccess.sql` (9.11) |
| Edge Function 6개 | `supabase/functions/billing-{prepare,confirm,cancel,resume,renew,webhook}/index.ts` (로직은 `supabase/functions/_shared/`) |
| 포트원 REST 클라이언트·웹훅 서명 검증 | `supabase/functions/_shared/PortOneApiClient.ts`·`PortOneWebhookSignature.ts` |
| 함수별 JWT 검증 설정 | `supabase/config.toml` (모두 `verify_jwt = false`, 사용자 함수는 함수 안에서 JWT를 검증) |

> **주의 — 토스페이먼츠에서 옮겨 오는 경우 — 가장 먼저 할 일**: 함수 배포·비밀 교체·웹 배포보다 **먼저** 운영 DB의 토스 시절 구독 행을 지우고 저장된 빌링키를 비운다(9.8의 1번 SQL). 토스 빌링키는 포트원에서 쓸 수 없어서, 남겨 두면 새 `billing-renew`가 매 청구 시각마다 실패를 세고(`PAST_DUE` → 재시도 3회 → `EXPIRED`) 그 사용자를 만료시킨다.

> 아래 Supabase 명령·SQL은 작성 시점의 Supabase 공식 문서(Edge Functions의 Secrets·Deploy·Function configuration·Scheduling, API keys)를 따랐다. 포트원 호출 형식은 포트원 V2 OpenAPI 스키마와 브라우저 SDK를 기준으로 했고, 실제 채널에서 확인하지 못한 부분은 **확인 필요**로 표시했다(9.10).

### 9.1 포트원 콘솔에서 값 확인

[포트원 관리자 콘솔](https://admin.portone.io)에 로그인한다. 메뉴 이름은 작성 시점 기준이며 바뀔 수 있다.

1. **채널 추가** — [결제 연동] → [연동 관리]에서 **테스트** 모드로 결제사 채널을 추가한다. 결제 유형은 **정기결제(빌링키 발급)** 를 지원하는 채널이어야 한다. 테스트 채널로는 실제 청구가 되지 않는다. 서버는 기본적으로 테스트 채널 빌링키·결제를 거부하므로, 테스트 단계에서는 함수 비밀 `PORTONE_ALLOW_TEST_CHANNEL=true`를 함께 넣는다(9.4·9.8).
2. **Store ID·채널 키** — [결제 연동] → [연동 정보] 화면에서 확인한다.
   - Store ID `store-<uuid>` — 공개 값. 웹 번들(`VITE_PORTONE_STORE_ID`, 9.7)과 함수 비밀(`PORTONE_STORE_ID`, 9.4) 두 곳에 같은 값을 넣는다.
   - 채널 키 `channel-key-<uuid>` — 공개 값. 웹 번들(`VITE_PORTONE_CHANNEL_KEY`)에만 넣는다. 서버는 빌링키에 묶인 채널로 청구하므로 채널 키가 필요 없다.
3. **V2 API Secret** — 같은 화면의 [식별코드・API Keys] → **V2 API** 탭에서 발급한다. **서버 비밀**이며 발급할 때 한 번만 표시된다. Edge Function 비밀(`PORTONE_API_SECRET`)에만 넣고 저장소·`.env*`·클라이언트·로그에 넣지 않는다. V1 API 키·시크릿은 쓰지 않는다.
4. **웹훅 시크릿** — [결제 연동] → [결제알림(Webhook) 관리]에서 웹훅을 등록할 때 확인한다(9.6). `whsec_`로 시작한다.

### 9.2 마이그레이션 적용

`0001_Init.sql`을 적용한 상태에서 `supabase/migrations/0002_Subscription.sql`을 적용한다(2절과 같은 방법 — SQL Editor에 붙여 넣어 실행하거나 `npx supabase db push`). 여러 번 실행해도 결과가 같다.

- 만드는 것: `public.subscriptions`, `public.payments`, `private.billing_customers`, `public.ridgeline_is_subscriber(uuid)`, 계획 한도 트리거(구독자 200·무료 3), 갱신·결제용 RPC `public.ridgeline_billing_*`(service_role만 실행 가능).
- `private` 스키마는 Data API의 노출 스키마(Project Settings → Data API의 Exposed schemas)에 **추가하지 않는다**. 빌링키는 이 스키마에만 있고 Edge Function이 RPC로만 읽는다.
- **주의**: `0001_Init.sql`을 다시 실행하면 계획 한도 트리거가 200 고정으로 돌아간다. 그 뒤에는 `0002_Subscription.sql`과 `0003_BetaAccess.sql`도 차례로 다시 실행한다.
- 이어서 `0003_BetaAccess.sql`을 적용한다(9.11).
- 확인: Table Editor에서 `subscriptions`·`payments`에 RLS가 켜져 있고, 로그인한 사용자가 자기 행만 읽을 수 있는지(쓰기는 거부) 본다.

### 9.3 함수 배포

Supabase CLI로 로그인·연결(2절 방법 B)한 뒤 저장소 루트에서 배포한다. `supabase/config.toml`의 `verify_jwt` 설정이 함께 적용된다.

```bash
# 함수 디렉터리의 모든 함수 배포
npx supabase functions deploy

# 또는 하나씩
for name in billing-prepare billing-confirm billing-cancel billing-resume billing-renew billing-webhook; do
  npx supabase functions deploy "$name"
done
```

- 함수는 `npm:@supabase/supabase-js@2`를 쓴다. 배포 시 Supabase가 번들링한다.
- 함수 주소: `https://<프로젝트 ref>.supabase.co/functions/v1/<함수 이름>`.
- `config.toml`을 쓰지 않는 배포 방식이라면 `billing-renew`·`billing-webhook`은 반드시 JWT 검증을 끈 상태여야 한다(대시보드 함수 설정의 "Enforce JWT verification" 등 — 메뉴 이름 **확인 필요**). 사용자 함수 4개는 켜져 있어도 함수 안 검증으로 동작하지만, 브라우저 preflight(OPTIONS)가 게이트웨이에서 막힐 수 있어 끄는 것을 기준으로 한다(**확인 필요**).

### 9.4 함수 비밀 설정

| 이름 | 값 |
| --- | --- |
| `PORTONE_API_SECRET` | 포트원 V2 API Secret (9.1) |
| `PORTONE_STORE_ID` | 포트원 Store ID `store-<uuid>` (9.1 — 웹의 `VITE_PORTONE_STORE_ID`와 같은 값) |
| `PORTONE_WEBHOOK_SECRET` | 포트원 웹훅 시크릿 `whsec_…` (9.6). 접두사 없는 base64 값도 받는다 |
| `PORTONE_ALLOW_TEST_CHANNEL` | **테스트 단계에서만** `true`. 정확히 `true`일 때만 테스트 채널(`SelectedChannelType` `TEST`) 빌링키·결제를 받는다. 없거나 다른 값이면 꺼짐(기본) — **실결제 전환 전에 반드시 지운다**(9.8) |
| `BILLING_CRON_SECRET` | 크론 호출 비밀. 운영자가 만든 충분히 긴 무작위 문자열 (예: `openssl rand -base64 48`) |
| `ALLOWED_ORIGINS` | CORS 허용 origin 쉼표 목록. **웹 origin만** 넣는다 — 웹 배포 주소·로컬 웹 개발 주소 (예: `https://ridgeline.example.app,https://localhost:5183`). 데스크탑 앱은 결제 함수를 부르지 않으므로(결제는 웹에서) 넣을 값이 없다. `Origin: null`(파일·샌드박스 문서)은 목록과 관계없이 거부한다 |

`SUPABASE_URL`과 서비스 키(새 키 체계 `SUPABASE_SECRET_KEYS`, 기존 `SUPABASE_SERVICE_ROLE_KEY`)는 Supabase가 함수에 자동으로 주입하므로 설정하지 않는다(`SUPABASE_`로 시작하는 이름은 직접 설정할 수도 없다). 함수는 `SUPABASE_SECRET_KEYS`의 `default` 키를 먼저 쓰고, 없으면 `SUPABASE_SERVICE_ROLE_KEY`를 쓴다.

값은 운영자가 직접 입력한다. 아래 `<...>` 자리에 실제 값을 넣는다.

```bash
npx supabase secrets set \
  PORTONE_API_SECRET='<포트원 V2 API Secret>' \
  PORTONE_STORE_ID='<포트원 Store ID>' \
  PORTONE_WEBHOOK_SECRET='<포트원 웹훅 시크릿>' \
  PORTONE_ALLOW_TEST_CHANNEL='true' \
  BILLING_CRON_SECRET='<무작위 크론 비밀>' \
  ALLOWED_ORIGINS='<허용 origin 목록>'

npx supabase secrets list   # 이름만 확인 (값은 표시되지 않는 해시)
```

- 명령줄 인자는 셸 기록에 남는다. 남기지 않으려면 저장소 **밖**에 임시 파일을 만들어 `npx supabase secrets set --env-file <파일 경로>`로 넣고 파일을 지운다. 저장소 안의 `.env*` 파일에 서버 비밀을 넣지 않는다.
- 비밀이 비어 있으면: `PORTONE_API_SECRET` 또는 `PORTONE_STORE_ID` 없음 → prepare·confirm은 503 `NOT_CONFIGURED`, renew는 아무것도 하지 않고 503. `BILLING_CRON_SECRET` 없음 → renew는 항상 401. `PORTONE_WEBHOOK_SECRET` 없음(또는 `whsec_<base64>`·`<base64>` 형식이 아님) → 웹훅은 항상 401.
- `PORTONE_ALLOW_TEST_CHANNEL`이 꺼져 있으면: 테스트 채널로 발급한 빌링키는 confirm에서 `CUSTOMER_KEY_MISMATCH`로 거부되고, 테스트 채널에서 승인된 결제는 성공으로 보지 않고 `NEEDS_REVIEW`(`TEST_CHANNEL`)로 닫는다(9.9). 위 명령의 `PORTONE_ALLOW_TEST_CHANNEL='true'`는 테스트 단계용이다.
- 이전 결제사 비밀(`TOSS_SECRET_KEY`·`TOSS_WEBHOOK_SECURITY_KEY`)이 남아 있으면 `npx supabase secrets unset TOSS_SECRET_KEY TOSS_WEBHOOK_SECURITY_KEY`로 지운다. 코드는 더 이상 읽지 않는다.
- 비밀을 바꾼 뒤 재배포는 필요 없다(**확인 필요** — 반영이 늦으면 함수를 다시 배포한다).

### 9.5 갱신 스케줄러 (pg_cron + pg_net + Vault)

`billing-renew`를 한 시간마다 부른다. 크론 비밀과 프로젝트 주소는 SQL에 직접 쓰지 않고 Vault에 넣어 두고 읽는다. 대시보드 **SQL Editor**에서 실행한다(값 자리는 운영자가 입력).

```sql
-- 1) 확장 (대시보드 Database → Extensions에서 켜도 된다)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2) Vault에 비밀 저장 — 크론 비밀은 함수 비밀 BILLING_CRON_SECRET과 같은 값
select vault.create_secret('https://<프로젝트 ref>.supabase.co', 'ridgeline_project_url');
select vault.create_secret('<BILLING_CRON_SECRET과 같은 값>', 'ridgeline_billing_cron_secret');

-- 3) 매시 5분에 billing-renew 호출
select cron.schedule(
  'ridgeline-billing-renew',
  '5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'ridgeline_project_url')
      || '/functions/v1/billing-renew',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ridgeline_billing_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  ) as request_id;
  $$
);
```

- `billing-renew`는 `verify_jwt = false`라 Supabase 키 헤더가 필요 없다. 공식 문서 예시는 `apikey` 헤더에 secret 키를 보내지만, 이 함수는 크론 비밀 헤더로만 인증하므로 secret 키를 Vault·요청에 둘 필요가 없다.
- 문서 주의 사항: 요청이 큐에서 기다리는 동안 DB에 로그인할 수 있는 역할은 헤더 값을 읽을 수 있다. 크론 비밀은 `billing-renew` 호출에만 쓰이므로(유출돼도 할 수 있는 일은 "지금 갱신 처리 실행") 피해 범위가 작다.
- `timeout_milliseconds`: 함수는 한 번에 최대 50건을 처리하고 실행 시간 예산(약 60초)을 넘기면 남은 건을 다음 실행으로 넘긴다. 청구 한 건은 포트원 결제 호출(제한 시간 60초)과 결과 조회(15초)로 최대 75초라 예산 끝에 시작한 청구까지 끝나도록 넉넉히 잡았다(pg_net의 허용 최대값 **확인 필요**). 중간에 끊겨 남은 `PENDING`은 다음 실행이 조회해 정리한다.
- 확인: `select * from cron.job;`, 실행 기록 `select * from cron.job_run_details order by start_time desc limit 10;`, 응답 `select * from net._http_response order by created desc limit 10;`(응답 본문은 처리 건수 요약뿐이다).
- 바꾸기: `select cron.unschedule('ridgeline-billing-renew');` 뒤 다시 등록. 크론 비밀을 바꾸면 함수 비밀과 Vault 값(`vault.update_secret`)을 함께 바꾼다.

### 9.6 웹훅 등록

1. 포트원 콘솔 [결제 연동] → [결제알림(Webhook) 관리]에서 **V2** 웹훅을 등록한다. 테스트 채널용과 실연동 채널용이 따로 있으므로(테스트/실연동 탭) 지금 쓰는 모드 쪽에 등록한다.
   - 주소: `https://<프로젝트 ref>.supabase.co/functions/v1/billing-webhook`
   - 웹훅 버전: 2024-04-25(본문 `{ type, timestamp, data }`).
   - 쓰는 이벤트는 `BillingKey.Deleted`(빌링키 삭제)뿐이다. 다른 이벤트(`Transaction.*`, `BillingKey.Issued` 등)는 받아도 200으로 무시한다. 결제 승인은 요청 안에서 확인하므로 결제 상태 이벤트는 필요 없다.
2. 표시되는 **웹훅 시크릿**(`whsec_…`)을 함수 비밀 `PORTONE_WEBHOOK_SECRET`에 넣는다.
3. 함수는 Standard Webhooks 규격으로 검증한다: `webhook-id`·`webhook-timestamp`(초)·`webhook-signature`(`v1,<base64>`, 공백으로 여러 개) 헤더와 원문 본문으로 `HMAC-SHA256(시크릿의 base64 디코드, "<id>.<timestamp>.<본문>")`을 계산해 하나라도 맞고, 전송 시각이 지금과 5분 안일 때만 받는다. 틀리면 401.
4. 처리: 그 빌링키의 구독이 유효 기간 안이면 `CANCELED`(기간 끝까지 사용, 다음 청구 없음), 기간이 지났으면 `EXPIRED`로 바꾸고 저장된 빌링키를 지운다. 모르는 이벤트·빌링키, JSON이 아닌 본문은 200으로 무시한다. 함수가 직접 빌링키를 지운 경우에도 웹훅이 오지만, 이미 지운 빌링키라 모르는 빌링키로 무시된다.
5. 그 계정에 결과 확인 전 결제(`PENDING`)가 있거나, 갱신 스케줄러가 그 구독을 처리 중이거나, 쓰기 충돌이 계속되면 **500**을 돌려준다. 포트원이 200이 아닌 응답에 최대 5번까지 다시 보내므로 PENDING이 정리된 뒤 반영된다.
6. 콘솔의 웹훅 테스트 호출로 401이 아닌 200이 오는지 확인한다(테스트 이벤트의 type이 무엇이든 서명이 맞으면 200).

### 9.7 클라이언트 설정

`.env.local`에 Store ID와 채널 키를 넣고 다시 빌드한다(5절과 같은 방식).

```dotenv
VITE_PORTONE_STORE_ID=<store-로 시작하는 Store ID>
VITE_PORTONE_CHANNEL_KEY=<channel-key-로 시작하는 정기결제 채널 키>
```

- 형식이 다른 값(예: API Secret·웹훅 시크릿을 잘못 넣음)이 있으면 build·dev가 실패한다(메시지에 값은 담지 않는다). 비워 두면 build는 그대로 되고, 구독 화면에 "결제가 아직 준비되지 않았습니다"가 보이며 다른 기능은 그대로 동작한다.
- 이전 변수 `VITE_TOSS_CLIENT_KEY`는 더 이상 읽지 않는다. 배포 환경(Vercel 등)의 환경 변수에서도 지운다.
- 웹 배포 주소와 로컬 웹 개발 주소를 함수 비밀 `ALLOWED_ORIGINS`에 넣어야 브라우저에서 함수를 부를 수 있다(9.4). 데스크탑 앱은 결제 함수를 부르지 않는다.
- 결제창은 `forceRedirect`로 열어 결과를 항상 복귀 주소의 쿼리(`?billing=return&…&billingKey=…` 또는 `&code=…`)로 받는다. 창의 형태(iframe·팝업·페이지 이동)는 결제사가 정한다.
- 웹 CSP는 포트원 SDK(`script-src https://cdn.portone.io`)와 포트원 결제 서버(`connect-src`·`frame-src https://checkout-service.prod.iamport.co`)만 허용한다. 결제사(PG)를 정한 뒤 그 결제사 결제창이 다른 도메인의 스크립트·iframe을 쓰면 CSP 위반이 나므로, 테스트 채널에서 브라우저 콘솔을 보고 필요한 도메인을 `src/shared/security/ContentSecurityPolicy.ts`에 더한다(9.10).
- 결제사에 따라 빌링키 발급에 구매자 전화번호·이름 등이 필수일 수 있다. 지금은 `customerId`·`email`·`fullName`만 보낸다. 테스트 채널에서 필수 값 오류가 나면 `src/web/PortOneBillingAdapter.ts`에서 보완한다.

### 9.8 테스트 채널 확인 순서와 실연동 전환

**테스트 채널 확인 (실제 청구 없음)**

1. **가장 먼저 — 토스 시절 구독 정리**: 운영 DB에 이전 결제사(토스페이먼츠)로 만든 구독이 있으면 **함수를 배포하기 전에** 지운다. 그 빌링키는 포트원에서 쓸 수 없어, 남겨 두면 새 `billing-renew`가 청구 시각마다 실패를 세고(`PAST_DUE` → 재시도 → `EXPIRED`) 빌링키 삭제 호출도 실패 로그를 남긴다(SQL Editor).
   ```sql
   -- 대상 확인 (토스 시절에 만든 구독 모두)
   select user_id, status, next_charge_at from public.subscriptions;
   -- 계정마다
   delete from public.subscriptions where user_id = '<사용자 uuid>';
   update private.billing_customers set billing_key = null where user_id = '<사용자 uuid>';
   -- 남은 PENDING 결제가 없는지 확인 (있으면 새 갱신 실행이 포트원 조회 "결제 없음"으로 FAILED로 닫는다)
   select id, kind, created_at from public.payments where status = 'PENDING';
   ```
   끝난 `payments` 행(`DONE`·`FAILED`)은 기록으로 남긴다.
2. 9.1의 테스트 채널·값 확보 → 9.4 함수 비밀 설정(**`PORTONE_ALLOW_TEST_CHANNEL=true` 포함**) → 9.3 함수 재배포 → 9.7 클라이언트 값으로 웹 배포.
3. 웹에서 구독 → 카드 등록 → 첫 결제가 `DONE`, 구독이 `ACTIVE`인지 확인한다. 포트원 콘솔 [결제 내역]에 같은 주문번호(`rl…`, 36자)가 보여야 한다.
4. 해지·재개, 콘솔에서 빌링키 삭제 → 웹훅으로 `CANCELED` 전환을 확인한다.
5. 결제창에서 사용자가 창을 닫았을 때 복귀 주소의 `code` 값을 함수 로그가 아닌 브라우저 주소창으로 확인한다(9.10의 사용자 취소 항목).

**실연동 전환 (코드 밖 전제)**

실제 결제를 받으려면 다음이 먼저 필요하다. 그 전에는 테스트 채널로만 운영한다.

- 사업자등록, 통신판매업 신고
- 결제사와 가맹 계약, **정기결제(빌링) 심사** — 포트원 콘솔에서 결제사 계약을 신청할 수 있다
- 사이트에 사업자 정보·이용약관·환불 규정 게시(`Terms.html`), 개인정보처리방침에 결제 처리 위탁(포트원·계약한 결제사) 명시. **지금 `Terms.html`·`Privacy.html`은 이전 결제대행사(토스페이먼츠)를 적고 있으므로 결제사가 정해진 뒤 고친다.**
- **테스트 채널 허용 끄기(필수)**: 실결제를 받기 전에 `npx supabase secrets unset PORTONE_ALLOW_TEST_CHANNEL`로 지운다(`secrets list`에 없어야 한다). 테스트 채널 키(`VITE_PORTONE_CHANNEL_KEY`)는 이미 배포한 옛 웹 번들에 공개돼 있어 누구나 그 채널로 빌링키를 발급할 수 있다. 허용이 켜진 채로 두면 테스트 채널 빌링키(실제 청구 없음)로 구독을 시작하거나 갱신해 Plus를 무료로 쓸 수 있다. 꺼져 있으면 서버가 빌링키 조회·결제 조회의 채널 type이 `LIVE`인 것만 받는다.
- 전환: 콘솔에 **실연동** 채널을 추가하고, 클라이언트 `VITE_PORTONE_CHANNEL_KEY`를 실연동 채널 키로 바꿔 웹을 다시 배포한다. 실연동 탭에 웹훅을 다시 등록하고 그 시크릿으로 `PORTONE_WEBHOOK_SECRET`을 바꾼다. Store ID·API Secret은 테스트와 같다(**확인 필요** — 실연동용 API Secret을 따로 발급해야 하는지 콘솔에서 확인).
- 테스트 채널로 만든 빌링키는 실연동 채널로 청구할 수 없다. 전환 전 테스트 구독은 1번처럼 정리한다(허용을 끈 뒤 남은 테스트 구독의 갱신 승인은 `NEEDS_REVIEW`(`TEST_CHANNEL`)로 닫히고 빌링키가 지워진다).

### 9.9 운영 메모

**구독 판정·상태 규칙** (서버 `RenewalDecision.ts`, DB `ridgeline_is_subscriber`, 클라이언트 `Entitlement.ts`가 같은 값을 쓴다 — `tests/BillingParity.test.ts`·`tests/BillingRenewal.test.ts`가 검사)

| 상태 | 구독자로 보는 기간 |
| --- | --- |
| `ACTIVE` | 기간 끝 + 3시간 (`ACTIVE_RENEWAL_GRACE_MS` — 크론 간격·지연 동안 갱신 반영 여유) |
| `CANCELED` | 기간 끝까지 (유예 없음) |
| `PAST_DUE` | 기간 끝 + 4일 (`PAST_DUE_GRACE_MS` — 재시도 3회가 모두 이 안에서 끝남) |

- 새 구독(prepare·confirm)은 구독자 판정이 아니라 행 상태로 정한다: 구독 없음·`EXPIRED`·기간이 끝난 `CANCELED`만 허용. `ACTIVE`·`PAST_DUE`는 유예가 지나도 `ALREADY_SUBSCRIBED`(갱신 스케줄러가 만료시키거나 사용자가 해지한 뒤 가능).

**동시성 처리 방식**

- 구독 행의 모든 쓰기는 `version` compare-and-set(`ridgeline_billing_write_subscription`)이다. 해지·재개·웹훅은 읽은 version이 바뀌었으면 다시 읽어 판단한다(최대 3번, 그래도 충돌이면 500 `UNKNOWN`). 그래서 "해지가 읽음 → 갱신이 반영 → 해지가 씀" 순서여도 갱신 결과(새 주기)를 덮어쓰지 않는다.
- 갱신 스케줄러는 점유 토큰(`renewal_lease`)을 적은 행만 처리하고, 점유 중에는 해지·재개·웹훅 쓰기를 받지 않는다(500, 잠시 뒤 다시).
- 첫 결제 `PENDING`이 있는 계정(기간이 끝난 해지 예약을 재구독 확정하는 중)은 갱신 점유 대상에서 빠지고, 만료 처리도 직전에 `PENDING`을 다시 확인해 있으면 건너뛴다. 만료 처리가 새 구독의 빌링키를 지우지 않게 하기 위함이다.
- 첫 결제(`ridgeline_billing_claim_first_payment`)와 갱신 청구(`ridgeline_billing_claim_renewal_payment`)는 계정 단위 advisory 잠금 안에서 허용 조건·진행 중 결제 없음을 확인하고 `PENDING` 행을 넣는다. 탭 두 개에서 서로 다른 빌링키로 확정해도 한 번만 청구된다.
- 포트원 결제 호출(`POST /payments/{주문번호}/billing-key`)은 제한 시간 60초, 빌링키 조회·결제 조회·빌링키 삭제는 15초다. 멱등키 헤더는 없고, 주문번호를 포트원 `paymentId`로 쓰므로 같은 주문번호는 한 번만 결제된다. 이미 결제된 주문번호로 다시 청구하면 `ALREADY_PAID` → 결제 조회로 그 결과를 쓴다.
- 결제 호출이 `PG_PROVIDER`(결제사 오류)로 끝나면 결제 조회로 확인한다: `FAILED`면 카드 거절(`CARD_REJECTED`), `PAID`면 성공, 그 밖·조회 실패면 결과 불명.
- 결제 호출이 성공해도 결제 조회의 상태가 `PAID`이고, 채널 type이 `LIVE`(또는 `PORTONE_ALLOW_TEST_CHANNEL=true`)이고, 응답에 `billingKey`가 있으면 청구한 빌링키와 같고, 금액이 같을 때만 성공으로 본다(200·`ALREADY_PAID`·`PG_PROVIDER` 뒤 조회 모두). 채널·빌링키가 맞지 않는 승인은 다시 청구하지 않고 `NEEDS_REVIEW`로 닫는다 — 미리 결제된 주문번호(`ALREADY_PAID`)로 다른 빌링키의 결제를 성공으로 오인하지 않게. 조회가 실패하면 결과 불명(PENDING으로 두고 다음 실행이 정리).
- 결제 호출이 오류 type을 알아볼 수 없는 4xx(JSON이 아님·type 없음)나 408로 끝나면 확정 실패가 아니라 결과 불명(`UNRECOGNIZED_ERROR`)으로 보고 PENDING으로 둔다. 알아볼 수 있는 포트원 오류 type은 원래 분류대로다.
- **운영자 설정 오류**: 결제 호출이 `UNAUTHORIZED`·`FORBIDDEN`·`CHANNEL_NOT_FOUND`(API Secret·권한·채널 설정 문제)로 끝나면 고객 결제 실패로 세지 않는다. 갱신은 그 결제 행을 그 코드로 `FAILED`로 닫고(포트원에 결제가 만들어지지 않았다), 재시도 횟수·상태·빌링키는 그대로 둔 채 다음 청구 시각만 6시간 뒤로 미룬다(`PROVIDER_CONFIG_RETRY_DELAY_MS`). 함수 로그에 `renewal_provider_config_error`(code = 오류 type)가 남는다. 첫 결제(confirm)는 503 `NOT_CONFIGURED`를 돌려준다. 주기마다 시도 번호는 10개뿐이라, 설정 오류를 2–3일 넘게 두면 시도 번호가 소진돼(`ATTEMPTS_EXHAUSTED`) 실패로 세기 시작한다 — 로그를 보면 바로 고친다.

**구독은 바뀌었는데 결제가 안 닫힌 경우**: 갱신에서 구독 쓰기(다음 주기로 넘김·실패 반영) 뒤 결제 닫기가 DB 오류로 실패하면 결제가 `PENDING`으로 남는다. 다음 갱신 실행(10분 이상 지난 PENDING)이 구독의 청구 시각이 그 결제 생성 시각보다 뒤인 것(= 이미 반영됨, `isRenewalPaymentApplied`)을 보고, 포트원 조회 결과대로 결제만 닫는다(`DONE`·`FAILED`·`NEEDS_REVIEW`). 주기를 한 번 더 넘기거나 실패를 두 번 세지 않고, 다음 청구 시각까지 기다리지 않으므로 해지·웹훅도 곧 풀린다. 첫 결제는 `isFirstPaymentApplied`가 같은 일을 한다.

**결과 확인 중(UNKNOWN)**: 결제 승인 응답을 받지 못하면(타임아웃·포트원 5xx·승인 뒤 조회 실패) 결제 행이 `PENDING`으로 남고 사용자는 "알 수 없는 오류"를 본다. 다음 갱신 실행(10분 이상 지난 PENDING)이 주문번호로 포트원에 조회해 `PAID`면 구독을 만들거나 다음 주기로 넘기고, 결제가 없거나 `FAILED`·`CANCELLED`면 `FAILED`로 닫는다(`failure_code`에 그 상태). `READY`·`PAY_PENDING`(아직 결과 없음)이면 그대로 두고 다시 청구하지 않는다. `PARTIAL_CANCELLED`(승인 뒤 일부 취소)는 `NEEDS_REVIEW`(`AMOUNT_MISMATCH`)로 닫는다. 그동안 같은 계정의 새 결제·해지·웹훅 반영은 막힌다.

**하루 시도 횟수**: 주문번호는 `rl` + `<사용자 UUID의 base36 25자>` + `<주기 시작 날짜 yyyymmdd(KST)>` + `<시도 번호 0–9>`(36자, 소문자·숫자 — 결제사 공통 제한 40자·영숫자 안)다. 같은 날짜 접두사로 10번을 다 쓰면

- `billing-confirm`은 포트원 결제를 부르지 않고 402 `PAYMENT_FAILED`(로그 `confirm_claim_rejected`, code `ATTEMPTS_EXHAUSTED`). 다음 날(KST) 다시 시도할 수 있다.
- `billing-renew`는 청구 없이 실패 1회로 센다(로그 `renewal_attempts_exhausted`) — `PAST_DUE`·24시간 뒤 재시도, 4번째면 `EXPIRED`.

**운영자 확인 필요 결제 (`NEEDS_REVIEW`)**: 승인은 났지만 구독에 반영할 수 없는 결제다. 자동 환불하지 않는다. 함수 로그에 `payment_needs_review`(code = 사유, paymentId = `payments.id`)가 남는다.

| 사유(`failure_code`) | 상황 | 자동 처리 |
| --- | --- | --- |
| `AMOUNT_MISMATCH` | 승인 금액이 그 결제의 요청 금액과 다름, 또는 결과 확인 조회에서 일부 취소(`PARTIAL_CANCELLED`) | 빌링키 삭제(다음 청구는 포트원 호출 없이 실패하므로 재청구 없음), 구독은 실패로 처리(갱신) 또는 만들지 않음(첫 결제) |
| `SUBSCRIPTION_NOT_ACTIVE` | 갱신 승인을 확인했을 때 구독이 이미 해지·만료됨 | 없음 |
| `INTERVAL_MISMATCH` | 남은 갱신 결제의 주기가 현재 구독과 다름 | 다음 주기로 넘긴다(이미 낸 돈으로 이용, 같은 주기 재청구 없음). 주기 차이 금액은 운영자가 정산 |
| `SUBSCRIPTION_NOT_STARTABLE` | 첫 결제 승인을 반영하려 했는데 이미 다른 구독이 있음 | 없음 |
| `TEST_CHANNEL` | 승인된 결제가 테스트 채널(또는 채널 type 없음)에서 났는데 `PORTONE_ALLOW_TEST_CHANNEL`이 꺼져 있음 — 실결제가 아님 | `AMOUNT_MISMATCH`와 같음(빌링키 삭제, 성공으로 반영하지 않음, 새 주문번호로 재청구 없음) |
| `PAYMENT_BILLING_KEY_MISMATCH` | 결제 조회 응답의 빌링키가 청구한 빌링키와 다름(미리 결제된 주문번호 등) | `AMOUNT_MISMATCH`와 같음 |

SQL Editor에서 조회한다.

```sql
select id, order_id, kind, plan_interval, amount, payment_key, failure_code, approved_at, created_at
from public.payments
where status = 'NEEDS_REVIEW'
order by created_at desc;
```

남은 갱신 결제의 금액은 그 결제를 만들 때의 금액과 승인 금액으로만 비교한다. 요금을 바꿔 배포한 뒤 남은 옛 금액 결제도 승인됐으면 정상 반영된다(재청구 없음).

확인 뒤 포트원 콘솔 [결제 내역]에서 환불(결제 취소)하거나 구독을 수동으로 맞춘다. 처리한 행은 상태를 바꾸지 말고(감사 기록) 별도 메모로 관리한다.

**계정 삭제 절차** (결제 기록은 남긴다)

1. 그 계정에 `PENDING` 결제가 없는지 확인한다 — 있으면 다음 갱신 실행이 정리한 뒤 진행한다.
   ```sql
   select id, status from public.payments where user_id = '<사용자 uuid>' and status = 'PENDING';
   ```
2. 저장된 빌링키를 포트원에서 삭제한다(콘솔 [빌링키 내역], 또는 API Secret으로 `DELETE https://api.portone.io/billing-keys/<빌링키>?storeId=<Store ID>`). 빌링키는 SQL Editor에서만 조회하고 어디에도 기록하지 않는다.
   ```sql
   select billing_key from private.billing_customers where user_id = '<사용자 uuid>';
   ```
3. 결제 고객 행을 지운다(뒤따르는 `BillingKey.Deleted` 웹훅은 모르는 빌링키로 무시된다).
   ```sql
   delete from private.billing_customers where user_id = '<사용자 uuid>';
   ```
4. 대시보드 Authentication → Users에서 사용자를 삭제한다. `subscriptions`는 함께 지워지고, `payments`는 `user_id`가 null이 된 채 남는다(전자상거래법상 대금결제 기록 보관). null 행은 RLS로 누구에게도 보이지 않는다.

**기타**

- **환불**은 자동화하지 않는다. 포트원 콘솔에서 처리한다.
- 함수 로그(대시보드 Edge Functions → Logs)에는 이벤트 이름, 오류 코드, 결제 행 id(`payments.id`)만 남는다. 키·빌링키·customerKey·사용자 ID·주문번호·포트원/결제사 원문 메시지는 남기지 않는다.
- Edge Function 실행 시간 제한: `billing-confirm`은 빌링키 조회(15초)·결제(60초)·결제 조회(15초)로 최악의 경우 90초(실패 시 빌링키 삭제 15초가 더해질 수 있다)다. 요금제별 실행 시간 제한(작성 시점 기본 150초)을 확인한다(**확인 필요**). 중간에 끊겨도 `PENDING`이 남아 갱신 실행이 조회 후 정리한다.

### 9.10 적용 후 확인 체크리스트

로컬에 Postgres·Deno·포트원 실호출 환경이 없어 코드 검사(정적 검사·단위 테스트)로만 확인한 항목이다(8번은 메모리 저장소 테스트로만 확인). 테스트 환경에 처음 적용한 뒤 하나씩 확인한다.

1. **마이그레이션**: `0002_Subscription.sql`을 새 DB와, 이미 한 번 적용한 DB에 다시 실행했을 때 둘 다 오류 없이 끝나고 같은 스키마가 되는지(`version` 열, `payments.user_id` nullable·`on delete set null`, 상태 check의 `NEEDS_REVIEW`).
2. **선점 원자성**: SQL Editor 세션 두 개에서 같은 계정으로 `ridgeline_billing_claim_first_payment`를 동시에 호출(`begin;` 안에서 한쪽을 커밋 전까지 붙잡기)했을 때 `PENDING`이 한 건만 생기고 다른 쪽은 `PAYMENT_IN_PROGRESS`·`ALREADY_SUBSCRIBED`인지.
3. **권한**: 로그인 사용자(authenticated) JWT로 `/rest/v1/rpc/ridgeline_billing_*`를 직접 호출하면 거부되는지, `ridgeline_is_subscriber(남의 uid)`가 `false`인지.
4. **포트원 연동(테스트 채널)**: 빌링키 발급 뒤 복귀 주소에 `billingKey`가 붙는지, 실패·창 닫기 때 붙는 `code` 값(사용자 취소 코드 — 지금은 알려진 값이 없어 결제 실패로 안내한다. 확인되면 `src/shared/billing/BillingCallback.ts`의 `USER_CANCEL_CODES`에 더한다), 빌링키 조회 응답의 `customer.id`·`methods[].card.issuer`, 결제 조회의 상태 값(`PAY_PENDING` 등), 주문번호 36자가 고른 결제사에서 받아들여지는지, 빌링키 삭제 뒤 `BillingKey.Deleted` 웹훅과 Standard Webhooks 헤더 형식.
5. **Deno 배포**: `npm:@supabase/supabase-js@2` 번들링, 서비스 키 환경 변수(`SUPABASE_SECRET_KEYS` JSON 형식·`SUPABASE_SERVICE_ROLE_KEY`) 읽기, 요금제의 함수 실행 시간 한도.
6. **크론**: pg_net `timeout_milliseconds` 값이 허용되는지, `cron.job_run_details`·`net._http_response`에 매시 실행 기록과 200 응답이 남는지.
7. **웹 CSP**: 고른 결제사의 실제 결제창에서 CSP 위반이 없는지(`form-action 'none'`, 결제사 도메인의 스크립트·iframe, 모바일 리디렉트 흐름, 카드사 이미지 등 `img-src`). 브라우저 개발자 도구 콘솔로 확인한다. SDK의 오류 수집(Sentry) 전송은 허용하지 않았으므로 콘솔에 그 위반이 보여도 결제에는 영향이 없다.
8. **결제 닫기 실패 복구**: 갱신 청구 성공 직후 `ridgeline_billing_settle_payment`가 실패하도록 만든 뒤(예: 테스트 DB에서 그 함수의 execute 권한을 잠시 회수), 10분 뒤 다음 실행에서 결제만 `DONE`으로 닫히고 구독의 `cycle_index`·`version`이 다시 바뀌지 않는지, 그 뒤 해지가 되는지.
9. **CORS**: supabase-js `functions.invoke`가 보내는 요청 헤더가 허용 헤더 목록(`authorization, x-client-info, apikey, content-type`)을 통과하는지(preflight가 204인지).

### 9.11 베타 개방 켜고 끄기

베타 동안에는 로그인한 모든 계정에 Plus 기능을 무료로 연다(스펙 F14-B). 개방 여부는 `public.app_settings`의 한 행(`beta_open`)으로 정하며, 앱을 다시 배포하지 않고 SQL로 바꾼다.

- 적용: `0002_Subscription.sql`을 적용한 상태에서 `supabase/migrations/0003_BetaAccess.sql`을 실행한다. 설정 행이 `beta_open = true`로 만들어진다(이미 있으면 값을 바꾸지 않는다). 여러 번 실행해도 결과가 같다.
- **주의**: `0002_Subscription.sql`을 다시 실행하면 계획 한도 함수가 베타 이전 정의(구독자 200·무료 3)로 돌아간다. 그 뒤에는 `0003_BetaAccess.sql`도 다시 실행한다.
- 권한: 로그인한 사용자(`authenticated`)는 읽기만 한다. `anon`은 읽지 못하고, 클라이언트에는 쓰기 권한이 없다.
- **주의**: 끄기는 `update`로만 한다. 행을 지우면(`delete`) 지금은 닫힘으로 보이지만, 마이그레이션을 다시 실행할 때 기본값 `true`로 행이 다시 만들어져 베타가 다시 열린다.

SQL Editor에서 실행한다.

```sql
-- 베타 끄기 (구독자만 Plus 기능)
update public.app_settings set beta_open = false, updated_at = now();

-- 다시 켜기
update public.app_settings set beta_open = true, updated_at = now();

-- 현재 값 확인
select beta_open, updated_at from public.app_settings;
```

- 앱은 구독 상태를 다시 읽을 때(로그인 직후, 구독 화면의 새로 고침, 데스크탑 창 포커스, 혜택 끝 다시 읽기) 설정을 함께 읽는다. 끈 뒤에는 그다음 읽기부터 잠긴다. 서버의 계획 한도(무료 3)는 끄는 즉시 적용된다.
- 끈 뒤 계획을 3개 넘게 가진 무료 계정은 기존 계획을 읽기·수정·삭제할 수 있고, 새로 추가만 막힌다.
- 설정을 읽지 못하면 앱은 베타를 닫힘으로 본다(실패하면 잠그는 원칙). 구독 상태 읽기는 그대로 성공으로 둔다. 단 인증 만료면 구독 읽기 실패처럼 로그아웃시킨다.

## 10. 등산로 타일 (F17)

국내 등산로·POI는 웹 정적 호스팅의 `trail-tiles/v1/`에서 받는다. 타일은 OSM 한국 추출본과 산림청 등산로로 로컬에서 만들어 웹과 함께 배포한다. 원천 데이터와 결과는 `data/`(gitignore)에 둔다.

1. **OSM 추출본**: Geofabrik에서 `https://download.geofabrik.de/asia/south-korea-latest.osm.pbf`를 받아 `data/`에 둔다.
2. **산림청 등산로**: 공공데이터포털 "산림청_등산로(산림문화·휴양정보)"(`https://www.data.go.kr/data/3034022/fileData.do`)의 산림청 등산로 정보 페이지에서 **"전체"** 버튼으로 `mountain.zip`을 받는다. 내려받기 전에 이용약관에 동의해야 한다. 받은 파일을 `data/`에 둔다(압축은 풀지 않는다).
3. **생성**:

   ```bash
   npm run trail-tiles -- --osm data/south-korea-latest.osm.pbf --kfs data/mountain.zip --out data/trail-tiles
   ```

   - 결과는 `data/trail-tiles/v1/manifest.json`과 칸별 `<칸 키>.json`이다. 읽기·합치기가 끝나고 쓰기 직전에 `v1/`의 이전 `.json`을 지운다(중간에 실패하면 이전 타일이 그대로 남는다).
   - 끝나면 칸 수, 등산로 수(OSM/산림청), POI 수(OSM/산림청), 전체 크기, 가장 큰 칸, OSM 노드에 잇지 못한 산림청 조각 끝점 수를 출력한다.
   - pbf를 두 번 읽고 메모리를 많이 쓴다(스크립트가 Node 힙을 8 GB로 늘려 실행한다). 몇 분 걸린다.
4. **확인·배포**: `npm run dev:web`이면 dev 서버가 `/trail-tiles/v1/*`를 `data/trail-tiles/v1/`에서 서빙한다. `npm run deploy:web`은 build할 때 타일을 `dist-web/trail-tiles/v1/`로 복사하고, 배포 전에 그 폴더를 검사한다(`scripts/trail-tiles/CheckTrailTiles.ts`). 매니페스트가 없거나 형식이 틀리거나 매니페스트에 적힌 칸 파일이 하나라도 없으면 문제 목록(빠진 칸 키는 처음 20개와 나머지 개수)을 출력하고 배포하지 않는다. 검사만 따로 하려면 build 뒤 `npx tsx scripts/trail-tiles/CheckTrailTiles.ts`.
   - **배포 크기**: 타일은 약 370 MB, 파일 약 1,290개다(2026-12 추출본 기준). 첫 배포 전에 Vercel 요금제의 배포 업로드 한도(파일 수·전체 크기·파일당 크기)를 확인한다. 한도를 넘으면 배포가 실패한다.
5. **갱신**: 월 1회 정도 추출본을 새로 받아 3–4를 다시 한다. 매니페스트 `builtAt`이 바뀌면 앱은 하루 안에 새 칸을 받는다.

- **라이선스**: 타일은 OSM 파생 데이터베이스라 **ODbL-1.0**이다. 매니페스트에 라이선스·출처(`© OpenStreetMap contributors, 산림청`)가 들어가고, 타일은 누구나 받을 수 있는 정적 파일로 공개된다. 산림청 자료는 이용허락범위 제한이 없다(자료 기준일 2016-12-31).

## 11. 등산로 현장 제보 (F22)

지도 위 현장 제보(통제·위험·길 훼손·시설 고장·야생동물·기타)를 저장한다. 스펙은 `docs/Spec.md` F22.

### 11.1 적용

- `0001_Init.sql`을 적용한 상태에서 `supabase/migrations/0004_FieldReports.sql`을 SQL Editor에서 실행한다(또는 `npx supabase db push`). 0002·0003과는 순서가 상관없다. 여러 번 실행해도 결과가 같다.
- 만드는 것:
  - 테이블 `public.field_reports` — `anon` 권한 없음, `authenticated`는 RLS 아래에서 본인 행만 `select`·`insert`·`delete`(수정 없음).
  - check 제약 — 종류 6가지, 위도 ±90°·경도 ±180°, 고도 −500–9000 m(없어도 됨), 메모 1–300자, 앞뒤 공백·줄바꿈·탭·CR 없이 (서버는 다듬지 않고 거부), 줄바꿈 외 제어문자 불가.
  - 트리거 — 작성·만료 시각을 서버 시각(`now()`, `now() + 30일`)으로 덮어쓰기, 계정당 최근 24시간 20건 한도(넘으면 `RIDGELINE_LIMIT_EXCEEDED`).
  - 조회 함수 `public.ridgeline_list_field_reports(min_lat, min_lng, max_lat, max_lng)` — `security definer`, `anon`·`authenticated`에 `execute`. 만료되지 않은 경계 상자 안의 제보를 최신순 최대 500개 돌려준다. 작성자(`user_id`)는 돌려주지 않고 `is_mine`(호출한 계정의 제보인지)만 준다.
- 앱 설정은 따로 없다. 조회·쓰기는 기존 Supabase 주소(`/rest/v1/`)로 가므로 CSP도 바꿀 것이 없다. 마이그레이션을 적용하지 않은 서버에 새 앱을 붙이면 지도 이동 때 "현장 제보를 불러오지 못했습니다." 안내가 한 번 뜨고 제보가 보이지 않는다.

### 11.2 적용 후 확인

- [ ] 로그인하지 않은 브라우저에서 산 근처로 줌 9 이상 들어가면 `rpc/ridgeline_list_field_reports` 요청이 200으로 돌아온다(빈 배열이어도 된다).
- [ ] 로그인한 뒤 "제보"로 하나 쓰면 지도에 바로 보이고 "제보했습니다. 30일 동안 표시됩니다." 토스트가 뜬다. Table Editor에서 `created_at`·`expires_at`이 서버 시각 기준(30일 차이)인지 본다.
- [ ] 다른 계정·비로그인에서는 같은 제보가 보이고 "삭제" 버튼이 없다. 쓴 계정에서는 "삭제"(확인 후)로 지워진다.
- [ ] 같은 계정으로 24시간 안에 21번째 제보를 쓰면 "하루 제보 한도(20건)를 넘었습니다. 내일 다시 시도해 주세요."가 나오고 작성 내용이 남는다.

### 11.3 운영: 제보 지우기·정리

검수 UI는 없다. 부적절한 제보는 SQL Editor에서 지운다(서비스 역할로 실행되므로 RLS와 무관하다).

```sql
-- 최근 제보 보기 (작성자 포함 — 운영자만)
select id, kind, note, lat, lng, user_id, created_at, expires_at
from public.field_reports
order by created_at desc
limit 50;

-- 제보 하나 지우기
delete from public.field_reports where id = '<제보 id>';

-- 한 계정의 제보 모두 지우기
delete from public.field_reports where user_id = '<사용자 id>';

-- 만료된 제보 정리 (조회에서는 이미 빠진다 — 저장 공간을 줄이려면)
delete from public.field_reports where expires_at < now();
```

- 계정을 지우면(Authentication → Users) 그 계정의 제보도 함께 지워진다(`on delete cascade`).

## 12. 서비스 이름 변경: Trail Studio (F23)

서비스 이름을 Ridgeline에서 Trail Studio로 바꾸면서 코드 밖에서 해야 하는 일이다. **웹 배포 전에** 1~4를 마친다. 내부 식별자(DB 함수 `ridgeline_*`, 오류 코드 `RIDGELINE_*`, 저장소 키 `ridgeline.*`, IndexedDB 이름, 크론 작업·Vault 비밀 이름, Supabase `project_id`)는 바꾸지 않으므로 마이그레이션·크론은 손대지 않는다.

| 항목 | 이전 | 이후 |
| --- | --- | --- |
| 기본 웹 주소 | `https://ridgeline-beige-chi.vercel.app` | `https://trail-studio.vercel.app` (옛 주소는 308로 넘긴다) |
| 모바일 로그인 redirect URL | `ridgeline://auth/callback` | `trailstudio://auth/callback` |
| 모바일 앱 ID (iOS·Android) | `com.ridgeline.app` | `app.trailstudio` |
| 데스크탑 appId · productName | `app.ridgeline.desktop` · `Ridgeline` | `app.trailstudio.desktop` · `Trail Studio` |
| 결제 주문명 | `Ridgeline Plus 월/연 구독` | `Trail Studio Plus 월/연 구독` |

1. **Vercel 별칭 추가**: Vercel 프로젝트 → Settings → Domains에서 `trail-studio.vercel.app`을 추가한다. 옛 별칭 `ridgeline-beige-chi.vercel.app`은 **지우지 않는다**(옛 링크·북마크를 새 주소로 넘기는 데 쓴다).
2. **`.env.local` 수정(직접)**: `VITE_PUBLIC_SITE_URL=https://trail-studio.vercel.app`. 공유 미리보기 절대 주소(`og:url`·`og:image`·`canonical`), 데스크탑·모바일의 처리방침·약관·구독 링크가 이 값으로 만들어진다.
   - **2번 이후 모바일(`npm run mobile:sync`)·데스크탑 앱을 다시 빌드한다.** 이미 빌드된 번들에는 옛 `VITE_PUBLIC_SITE_URL`이 박혀 있어 등산로 타일·처리방침 링크가 옛 주소를 가리키고, 모바일 CSP `connect-src`도 옛 주소만 허용한다(WebView의 타일 요청이 새 주소로 넘겨지면 CSP에 막힌다).
3. **Supabase Authentication → URL Configuration**:
   - **Site URL**을 `https://trail-studio.vercel.app`으로 바꾼다.
   - **Redirect URLs**에 `https://trail-studio.vercel.app/`(끝 슬래시까지)와 `trailstudio://auth/callback`을 추가한다.
   - 옛 항목(`https://ridgeline-beige-chi.vercel.app/`, `ridgeline://auth/callback`)은 넘어가는 동안 남겨 둔다. 새 버전 배포와 모바일 앱 재설치가 끝나면 지운다.
4. **결제 Edge Function**:
   - 함수 비밀 `ALLOWED_ORIGINS`에 `https://trail-studio.vercel.app`을 추가한다(옛 주소는 넘어가는 동안 남겨 둔다): `npx supabase secrets set ALLOWED_ORIGINS=<기존 값>,https://trail-studio.vercel.app`.
   - 주문명이 `Trail Studio Plus …`로 바뀌었으므로 함수를 다시 배포한다(9.3 `npx supabase functions deploy`). 클라이언트와 서버 주문명은 패리티 테스트로 묶여 있다.
5. **웹 배포**: `npm run deploy:web`. 배포 뒤 확인한다.
   - `curl -sI https://ridgeline-beige-chi.vercel.app/?code=x` → `308`, `location: https://trail-studio.vercel.app/?code=x`.
   - `curl -sI "https://ridgeline-beige-chi.vercel.app/app/?subscribe=1"` → `308`, `location: https://trail-studio.vercel.app/?subscribe=1`.
   - `curl -sI https://trail-studio.vercel.app/` → `200`(넘기지 않음).
   - 308은 경로·쿼리를 유지하지만, 전환 **전에** 옛 주소에서 시작한 로그인·결제는 새 주소에서 끝나지 않는다(PKCE verifier·Supabase 세션이 옛 origin 저장소에 있다). 전환 뒤 새 주소에서 시작한 흐름만 정상 완료되므로, 그 사이 사용자는 새 주소에서 다시 시도해야 한다.
   - 옛 주소의 브라우저 저장 데이터(기기에만 저장한 웹 계획, 로그인 세션)는 새 주소로 옮겨지지 않는다 — 알려진 한계로 받아들였다(스펙 F23). 로그인 사용자는 새 주소에서 다시 로그인하면 된다.
   - 새 주소에서 로그인(구글·카카오)과 구독 화면(`/?subscribe=1`)이 열리는지, 공유 미리보기(카카오 공유 디버거 캐시 초기화 후)에 새 이름·이미지가 나오는지.
6. **OAuth 공급자 화면(권장)**: Google OAuth 동의 화면의 앱 이름·홈페이지(8절 "Google OAuth 앱 게시"), Kakao 앱 이름·플랫폼(Web) 도메인에 새 이름·주소를 넣는다. 승인된 도메인에 `trail-studio.vercel.app`이 필요하면 추가한다.
7. **소개 페이지 캡처 다시 만들기**: 경로 분석 등 앱 화면이 보이는 캡처(`src/web/public/landing/*.webp`)에는 옛 상단바 글자가 찍혀 있다. 새 주소 배포 뒤 `npm run capture-landing`으로 다시 만들고 한 번 더 배포한다.

**데스크탑**: 설치 파일 이름이 `Trail Studio-<버전>-<arch>.dmg`·`Trail Studio-Setup-<버전>-x64.exe`로 바뀐다. appId가 바뀌므로 macOS·Windows는 다른 앱으로 보며, 사용자는 옛 앱(`Ridgeline.app`/Ridgeline 설치본)을 지우고 새로 설치한다. 계획 파일·캐시가 있는 userData 폴더는 이름과 관계없이 기존 `RIDGELINE` 폴더(macOS `~/Library/Application Support/RIDGELINE`, Windows `%APPDATA%\RIDGELINE`)를 그대로 쓴다(`src/main/UserDataPath.ts`).

**모바일**: 스토어 출시 전이므로 옛 앱 ID·딥링크 스킴은 남기지 않는다. 앱 ID가 바뀌어 기기에는 새 앱으로 설치되므로, 테스트 기기의 옛 앱(`com.ridgeline.app`)은 지운다. 네이티브 프로젝트를 다시 맞추려면 `npm run mobile:sync`를 실행한다(생성 파일 `capacitor.config.json`도 새 appId로 바뀐다).

## 13. 계획 공유(링크)·수정 권한 (F31)

저장한 계획을 보기 링크·수정 링크로 공유한다(`https://trail-studio.vercel.app/#share=<토큰>`). 스펙은 `docs/Spec.md` F31.

### 13.1 적용

- `0001_Init.sql`·`0002_Subscription.sql`·`0003_BetaAccess.sql`을 적용한 상태에서 `supabase/migrations/0005_PlanShares.sql`을 SQL Editor에서 실행한다(또는 `npx supabase db push`). 0004와는 순서가 상관없다. 여러 번 실행해도 결과가 같다.
- 만드는 것:
  - 테이블 `public.plan_shares`(계획 하나당 공유 한 행 — 보기·수정 토큰, null이면 꺼짐)·`public.plan_share_editors`(수정 링크 편집자, 공유당 20명). 둘 다 RLS를 켜고 정책이 없으며 `anon`·`authenticated` 테이블 권한이 없다. 계획·계정을 지우면 함께 지워진다(`on delete cascade`).
  - `security definer` 함수 6개 — `ridgeline_get_plan_share`·`ridgeline_set_plan_share`·`ridgeline_save_shared_plan`·`ridgeline_list_shared_plans`·`ridgeline_leave_shared_plan`은 `authenticated`만, `ridgeline_open_shared_plan`(링크 열기)만 `anon`에도 `execute`. 내부용 `ridgeline_new_share_token`은 어느 역할에도 주지 않는다.
  - 링크 새로 켜기(꺼져 있던 링크 켜기·수정 링크 새로 만들기)는 구독자 또는 베타 개방 중만(`RIDGELINE_SUBSCRIPTION_REQUIRED`). 끄기(하나만 끄기 포함)는 구독이 끝나도 되고, 이미 켠 링크는 구독·베타가 끝나도 계속 열린다(의도). 권한이 없으면 `RIDGELINE_SHARE_FORBIDDEN`.
  - 수정 링크를 열거나 로그인한 것만으로는 편집자로 등록되지 않는다 — 앱의 "수정 참여"(`ridgeline_open_shared_plan(p_token, p_join => true)`)를 눌러야 등록된다.
  - 공유 저장은 계획 모양(객체 + `name` 문자열·`mountain` 객체·`path`·`waypoints` 배열)만 받고(`RIDGELINE_INVALID_PLAN`), `updatedAt`은 서버 시각으로 덮어쓰고 `createdAt`은 지킨다. 세부 검증을 통과하지 못한 계획은 주인 앱의 "손상된 계획" 묶음에서 삭제하거나 공유를 끌 수 있다.
  - 공유받은 목록(`ridgeline_list_shared_plans`)은 요약(수정 토큰·계획 이름·산 이름·수정 시각)만 돌려준다.
  - 이 파일을 예전 버전으로 이미 적용했다면 다시 실행한다 — `ridgeline_open_shared_plan(text)`·옛 `ridgeline_list_shared_plans()`를 지우고 새 시그니처·결과 열로 만든다.
- 필요하면 게이트웨이 rate limit 검토.
- 앱 설정은 따로 없다. 호출은 기존 Supabase 주소(`/rest/v1/rpc/…`)로 가므로 CSP도 바꿀 것이 없다. 공유 주소는 웹은 현재 주소, 데스크탑은 `VITE_PUBLIC_SITE_URL`로 만든다(데스크탑에 이 값이 없으면 링크 주소를 보이지 않고 안내한다). 마이그레이션을 적용하지 않은 서버에 새 앱을 붙이면 공유 창이 "공유 상태를 불러오지 못했습니다."로, 링크 열기는 "공유 링크를 열 수 없습니다."로 끝난다.

### 13.2 적용 후 확인

- [ ] Database → Tables에서 `plan_shares`·`plan_share_editors`에 RLS가 켜져 있고 정책이 0개인지 본다.
- [ ] Database → Functions에서 위 함수 7개가 `security definer`(내부용 토큰 함수만 invoker)인지, SQL Editor에서 `select grantee, routine_name from information_schema.routine_privileges where routine_name like 'ridgeline_%share%' order by 2, 1;`로 `anon`이 `ridgeline_open_shared_plan`에만 있는지 본다.
- [ ] 로그인한 계정에서 저장된 계획의 "공유" → 보기 링크를 켜고 복사한 주소를 시크릿 창(비로그인)에서 열면 계획이 열리고 "공유받은 계획 · 읽기 전용" 배너가 보이며, 주소창에서 `#share=…`가 지워진다.
- [ ] 수정 링크를 다른 계정으로 열면(비로그인이면 배너의 "로그인" 뒤) "이 계획을 함께 수정할 수 있습니다" 배너가 보이고 주인의 공유 창은 아직 "편집자 0명"이다. "수정 참여"를 누르면 "수정 가능" 배너로 바뀌고 "편집자 1명"이 된다. 저장하면 주인 계정에서 목록을 새로 고쳤을 때 바뀐 내용이 보인다.
- [ ] 베타를 끄고 구독하지 않은 주인 계정에서 보기·수정 링크 중 하나만 끄면 되고, 남은 링크는 계속 열린다.
- [ ] "수정 링크 새로 만들기" 뒤에는 옛 수정 링크가 열리지 않고 편집자 수가 0명이 된다. 보기 링크를 끄면 그 링크도 열리지 않는다.
- [ ] 베타를 끄고(9.11) 구독하지 않은 계정에서 링크를 켜면 거부되고, 켜져 있던 링크 끄기는 된다.

### 13.3 운영: 공유 끄기

```sql
-- 특정 계획의 공유 끄기 (편집자 등록도 함께 지워진다)
delete from public.plan_shares where owner_id = '<사용자 id>' and plan_id = '<계획 id>';

-- 공유 현황 (토큰은 보지 않는다)
select s.id, s.owner_id, s.plan_id, s.view_token is not null as is_view_on, s.edit_token is not null as is_edit_on,
  (select count(*) from public.plan_share_editors as e where e.share_id = s.id) as editor_count, s.updated_at
from public.plan_shares as s
order by s.updated_at desc
limit 50;
```

## 14. 이용 지표 (F34)

`supabase/migrations/0006_AppEvents.sql`을 적용하면 `public.app_events` 표와 기록 함수 `ridgeline_track_event`, 365일 보관 작업(`ridgeline-app-events-retention`, pg_cron)이 생긴다. 읽기는 SQL Editor(또는 `supabase db query --remote=<ref> --read-only`)에서만 한다.

홍보 링크에는 `?ref=<채널>`(영문 소문자·숫자·`_`·`-`, 32자 이하)을 붙인다. 예: `https://trail-studio.vercel.app/?ref=threads`, `https://trail-studio.vercel.app/about/?ref=cafe`.

**내부 방문 빼기**: 운영자·테스트 브라우저는 `https://trail-studio.vercel.app/?internal=1`을 한 번 열어 둔다. 그 브라우저는 그 뒤로 이벤트를 보내지 않는다(되돌리기 `?internal=0`). 자동화 도구로 화면을 열 때도 주소에 `internal=1`을 붙인다. 모바일 앱과 표시 전에 쌓인 기록은 아래처럼 운영자 계정으로 로그인한 적이 있는 방문자를 빼고 본다(계정 id는 `auth.users`에서 확인).

```sql
with internal as (
  select distinct visitor_id from public.app_events
  where user_id in ('<운영자 계정 id>', '<시연 계정 id>')
)
select name, count(*) as events, count(distinct visitor_id) as visitors
from public.app_events
where visitor_id not in (select visitor_id from internal)
group by name
order by events desc;
```

**최근 7일 이벤트 수**

```sql
select name, count(*) as events, count(distinct visitor_id) as visitors
from public.app_events
where created_at > now() - interval '7 days'
group by name
order by events desc;
```

**채널별 방문자 → 가상 등산 → 로그인 (최근 30일)**

```sql
with first_touch as (
  select distinct on (visitor_id) visitor_id, nullif(props->>'ref', '') as ref
  from public.app_events
  where name in ('APP_OPEN', 'ABOUT_VIEW') and created_at > now() - interval '30 days'
  order by visitor_id, created_at
)
select coalesce(f.ref, '(없음)') as ref,
       count(distinct f.visitor_id) as visitors,
       count(distinct e.visitor_id) filter (where e.name = 'FLYTHROUGH_START') as flythrough,
       count(distinct e.visitor_id) filter (where e.name = 'SIGN_IN') as signed_in,
       count(distinct e.visitor_id) filter (where e.name = 'SUBSCRIBE_DONE') as subscribed
from first_touch f
left join public.app_events e on e.visitor_id = f.visitor_id
group by 1
order by visitors desc;
```

**직전 사이트별 방문자 (최근 30일, 2026-12-27부터 기록)**: 로그인하고 돌아온 방문은 로그인 공급자 도메인이 남으므로 방문자의 첫 이벤트만 본다. `(없음)`은 직접 입력했거나 직전 사이트가 알리지 않은 방문이다.

```sql
with first_touch as (
  select distinct on (visitor_id) visitor_id, platform,
         nullif(props->>'ref', '') as ref, nullif(props->>'referrer', '') as referrer
  from public.app_events
  where name in ('APP_OPEN', 'ABOUT_VIEW') and props ? 'referrer' and created_at > now() - interval '30 days'
  order by visitor_id, created_at
)
select platform, coalesce(ref, '(없음)') as ref, coalesce(referrer, '(없음)') as referrer, count(*) as visitors
from first_touch
group by 1, 2, 3
order by visitors desc;
```

**일별 방문자 (화면 구분)**

```sql
select date_trunc('day', created_at at time zone 'Asia/Seoul') as day, platform, layout,
       count(distinct visitor_id) as visitors
from public.app_events
where name in ('APP_OPEN', 'ABOUT_VIEW') and created_at > now() - interval '30 days'
group by 1, 2, 3
order by 1 desc, 2, 3;
```

**가입(새 계정)과 그 계정의 첫 유입 출처**: 가입은 `auth.users.created_at`으로 센다. 가입 출처는 `raw_user_meta_data->>'signup_ref'`(F33)로도 볼 수 있다.

```sql
select date_trunc('day', created_at at time zone 'Asia/Seoul') as day,
       coalesce(raw_user_meta_data->>'signup_ref', '(없음)') as ref,
       count(*) as signups
from auth.users
group by 1, 2
order by 1 desc;
```

기록 함수는 anon도 부를 수 있어 누구나 행을 넣을 수 있다. 이상한 행이 많이 쌓이면 게이트웨이에서 요청 수를 제한한다(범위 밖).

## 15. 계정 삭제 (F35)

앱스토어 심사 지침 5.1.1(v)에 따라 앱 설정과 웹 계정 메뉴에서 계정을 지울 수 있다.

1. `supabase/migrations/0007_AccountDeletion.sql` 적용 — service_role 전용 함수 `ridgeline_delete_account`.
2. Edge Function 배포: `supabase functions deploy account-delete --project-ref <ref>` (설정은 `supabase/config.toml` — 함수 안에서 JWT 검증). 비밀 값은 결제 함수와 같은 것을 쓴다(포트원 빌링키 삭제).
3. 함수 비밀 `ALLOWED_ORIGINS`에 모바일 앱 origin을 더한다: iOS `capacitor://localhost`, Android `https://localhost`. 앱의 WebView가 이 Origin으로 함수를 부른다(없으면 403).

삭제 순서: 결과 확인 전 결제가 있으면 거절(잠시 뒤 다시) → 저장된 빌링키를 포트원에서 삭제(실패해도 계속) → `auth.users` 행 삭제. 계획·설정·즐겨찾기·최근 산·공유·현장 제보·구독·결제 고객 정보는 외래 키로 함께 지워지고, 결제 기록(payments)과 이용 기록(app_events)은 계정 연결만 끊고 남는다.

## 16. Apple 로그인 (iOS 앱 심사 4.8)

iOS 앱이 Google·카카오 로그인을 쓰므로 Apple 로그인도 있어야 한다. 앱 코드는 준비되어 있고(`AuthProvider.APPLE`, Apple 모양 버튼), 아래 설정만 하면 로그인 창에 나타난다. 비밀 값(키 파일·Client Secret)은 운영자가 직접 다룬다.

**현재 운영 설정 (2026-12-11)**: Apple 팀 `SUZ336H4W3`(앱 서명 팀도 같음), App ID `app.trailstudio`, Services ID `app.trailstudio.signin`, 키 ID `KR992LJC83`. Supabase Client IDs는 `app.trailstudio.signin,app.trailstudio`. Client Secret은 2026-12-11에 만들었고 **약 6개월 뒤(2027-06 초) 만료**된다.

Client Secret 갱신: `node scripts/apple/GenerateAppleClientSecret.mjs <AuthKey_KR992LJC83.p8 경로>` → 클립보드에 복사된 값을 Supabase Apple 공급자의 Secret Key에 붙여 넣고 저장. 키 파일은 저장소 밖에 보관한다.

1. Apple Developer → Certificates, Identifiers & Profiles
   - App ID `app.trailstudio`에 **Sign in with Apple** 사용을 켠다.
   - **Services ID**를 만든다(예: `app.trailstudio.signin`). Sign in with Apple을 켜고 Configure에서 Primary App ID는 `app.trailstudio`, Domain은 `<ref>.supabase.co`, Return URL은 `https://<ref>.supabase.co/auth/v1/callback`.
   - **Key**를 만들어 Sign in with Apple을 켜고 `.p8` 파일을 받는다(한 번만 받을 수 있다). Key ID와 Team ID를 적어 둔다.
2. Supabase 대시보드 → Authentication → Sign In / Providers → Apple
   - 켜고 Client IDs에 Services ID(웹 OAuth용)를 넣는다.
   - Secret Key: Supabase 문서의 생성 도구로 `.p8`·Key ID·Team ID·Services ID에서 Client Secret(JWT)을 만들어 넣는다. **6개월마다 만료**되므로 갱신 일정을 적어 둔다.
3. 웹·앱 빌드 환경 `VITE_AUTH_PROVIDERS`에 `apple`을 더한다(예: `apple,google,kakao` — 버튼이 이 순서로 나온다). 웹은 `.env.local` 수정 후 다시 배포, 앱은 다시 빌드.
4. 확인: 로그인 창에 "Apple로 계속하기"(흰 버튼·Apple 로고)가 보이고, 웹과 iOS 앱에서 로그인한 뒤 돌아오는지.

참고: Apple로 로그인한 사용자가 계정을 지울 때 Apple 토큰 철회(revoke)는 하지 않는다(Supabase가 Apple refresh token을 넘겨주지 않는다). 사용자는 iPhone 설정 → Apple ID → Apple로 로그인에서 연결을 끊을 수 있다.

