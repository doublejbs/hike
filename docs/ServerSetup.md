# 서버 설정 (Supabase)

Ridgeline은 로그인과 계정 데이터(계획·설정·즐겨찾기·최근 본 산) 저장에 [Supabase](https://supabase.com)를 쓴다. 설정이 없거나 잘못되면 앱은 지도 대신 설정 안내 화면을 보여 준다. 이 문서는 처음 한 번 해야 하는 서버 준비 절차를 적는다.

> Supabase 대시보드는 자주 바뀐다. 아래 메뉴 이름은 작성 시점 기준이며 버전에 따라 이름이나 위치가 다를 수 있다.

## 1. 프로젝트 만들기

1. Supabase에 로그인해 새 프로젝트를 만든다. 리전은 사용자와 가까운 곳(예: 서울 `ap-northeast-2`)을 고른다.
2. 프로젝트가 준비되면 프로젝트 설정의 API 화면(버전에 따라 "Project Settings → API" 또는 "API Keys"·"Data API" 등으로 나뉘어 있을 수 있음)에서 두 값을 확인한다.
   - **Project URL** — `https://<프로젝트 ref>.supabase.co` 형태
   - **공개용 키** — `anon` 키 또는 `publishable` 키(`sb_publishable_...`)

> **경고: `service_role` 키(또는 `secret` 키, `sb_secret_...`)는 절대 앱이나 `.env.local`에 넣지 않는다.** 이 키는 RLS를 무시하고 모든 사용자의 데이터에 접근할 수 있다. 데스크탑 앱과 웹 번들은 사용자 손에 그대로 전달되므로 그 안의 값은 공개된 것으로 봐야 한다. 실수로 넣었거나 노출됐다면 대시보드에서 즉시 키를 재발급(rotate)한다. 앱은 `sb_secret_` 키와 `role`이 `anon`이 아닌 JWT 키를 감지하면 실행하지 않고 설정 안내 화면에서 거부한다(빌드의 CSP에도 넣지 않는다). `VITE_*` 값은 번들에 그대로 들어가므로, 이런 키가 환경 변수에 있으면 `npm run build`·`npm run build:web`·dev 서버가 키 값 없이 안내 문구만 남기고 **실패**한다.

## 2. 데이터베이스 마이그레이션 적용

스키마는 `supabase/migrations/0001_Init.sql` 하나다. 테이블 4개(`plans`, `user_settings`, `favorite_mountains`, `recent_mountains`), RLS 정책, 크기 check 제약, 계정당 개수 제한 트리거(계획·즐겨찾기는 거부, 최근 본 산은 초과분 정리)를 만든다. 여러 번 실행해도 결과가 같도록 작성돼 있다.

둘 중 한 가지 방법으로 적용한다.

### 방법 A — 대시보드 SQL Editor

1. 대시보드 왼쪽 메뉴의 **SQL Editor**를 연다.
2. 새 쿼리를 만들고 `supabase/migrations/0001_Init.sql` 내용을 전부 붙여 넣은 뒤 실행(Run)한다.
3. **Table Editor**(또는 Database → Tables)에서 테이블 4개가 생기고 각 테이블에 RLS가 켜져 있는지 확인한다.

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
| 웹 로컬 개발 | `https://localhost:5183/` (dev 서버 주소·포트에 맞춘다) |
| 웹 배포 | 배포 주소, 예: `https://ridgeline.example.com/` |

- 웹은 현재 페이지(origin + 경로)를 redirect URL로 쓴다. 앱을 하위 경로에 배포했다면 그 경로까지 포함해 등록한다.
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
- `VITE_AUTH_PROVIDERS` — 쉼표로 구분, 허용값 `google`·`kakao`·`github`. 비워 두거나 알 수 없는 값만 있으면 `google,kakao`.

데스크탑(main·renderer)과 웹이 같은 변수를 읽는다. 값을 바꾼 뒤에는 dev 서버를 다시 띄우거나 다시 빌드한다(빌드 시점에 번들과 CSP에 들어간다).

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
   npm run deploy:web   # = npm run build:web && vercel deploy dist-web --prod
   ```

   - `dist-web/`를 그대로 올리는 정적 배포다. Vercel의 빌드 단계는 쓰지 않는다.
   - `dist-web/vercel.json`(원본 `src/web/public/vercel.json`)이 보안 헤더(`X-Content-Type-Options`·`Referrer-Policy`·`X-Frame-Options`·`Strict-Transport-Security`)와 캐시(`assets/` 1년 immutable, `index.html` no-cache)를 설정한다. CSP는 index.html의 meta 태그가 담당한다.
   - 개인정보처리방침은 `https://<배포 주소>/Privacy.html`로 열린다.
3. 배포 주소(예: `https://ridgeline.example.app/`)를 Supabase **Authentication → URL Configuration**에 넣는다.
   - **Redirect URLs**에 배포 주소를 끝 슬래시까지 그대로 추가한다(웹은 사이트 루트로 돌아온다. 4절 참고).
   - **Site URL**을 배포 주소로 바꾼다.
4. 데스크탑 로그인 화면에 처리방침 링크를 보이려면 `.env.local`에 `VITE_PUBLIC_SITE_URL=https://<배포 주소>`를 넣고 데스크탑을 다시 빌드한다(없으면 데스크탑에서는 링크를 숨긴다).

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

- 결과: `release/Ridgeline-<버전>-arm64.dmg`(Apple Silicon), `release/Ridgeline-<버전>-x64.dmg`(Intel). 설정은 `electron-builder.yml`.
- 앱 아이콘을 바꾸려면 `build/Icon.svg`를 고친 뒤 `npm run icon`으로 `build/Icon.png`·`build/Icon.icns`를 다시 만든다.
- 패키지에는 `out/`과 `package.json`만 들어간다. `.env.local`은 들어가지 않으며 서버 설정은 빌드 시 번들에 박힌다.

**서명 없는 앱 처음 열기** — Developer ID 서명·공증을 하지 않으므로 처음 열 때 macOS가 "확인되지 않은 개발자" 경고로 막는다.

1. DMG를 열고 `Ridgeline.app`을 응용 프로그램 폴더로 끈다.
2. Finder에서 앱을 **우클릭(Control-클릭) → 열기** → 경고 창에서 **열기**를 누른다.
3. 열기 버튼이 없으면(macOS 15 이상) 한 번 실행을 시도한 뒤 **시스템 설정 → 개인정보 보호 및 보안**의 "Ridgeline이(가) 차단되었습니다" 옆 **그래도 열기**를 누르고 암호로 확인한다.
4. "손상되었기 때문에 열 수 없습니다"가 뜨면(서명이 없는 Apple Silicon 앱을 내려받았을 때) 터미널에서 격리 속성을 지운 뒤 다시 연다: `xattr -dr com.apple.quarantine /Applications/Ridgeline.app`.

한 번 허용하면 이후에는 그냥 열린다.
