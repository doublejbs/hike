# App Review 회신 (Guideline 2.1 정보 요청, 2026-12-12)

1.0(2)가 "2.1 Information Needed"로 반려됐다. 버그 지적이 아니라 아래 정보를 요구했다. 같은 내용을 심사 메모(App Review Information → Notes)에도 넣는다.

1. 실기기(최신 iOS)에서 찍은 화면 녹화: 앱 실행부터 시작해 로그인·계정 삭제 흐름까지 보여야 한다
2. 앱의 목적과 대상
3. 주요 기능 사용 방법(데모 계정 포함)
4. 사용하는 외부 서비스
5. 지역별 차이
6. 규제 산업·보호된 제3자 자료 관련 서류
7. 앱 내 구입

## 녹화 (2026-12-12, iPhone 15 Pro)

카카오 로그인으로 찍었고, 계정 삭제는 실제로 끝까지 진행했다. 두 영상을 이어 붙여 720p로 줄인 파일을 첨부했다.

### 녹화 순서 (iPhone 실기기, 1~2분)

1. 홈 화면에서 Trail Studio를 탭해 실행
2. 계획 탭 → 인기 코스 미리 보기 → 코스 하나 열기 → 3D 지형 → 가상 등산 재생
3. 설정 → 로그인 → 이메일 로그인(데모 계정)
4. 내 계획 목록 → 계획 하나 열기 → 산행 화면(현재 위치·진행률)
5. 설정 → 구독(무료/베타 안내, 결제 없음) → 계정 → 계정 삭제 화면(확인 대화상자까지만 보여 주고 취소)

## 회신 본문 (영문)

Hello App Review team,

Thank you for the review. Here is the requested information. The same text has been added to the Notes field of the App Review Information section.

1. Screen recording
A screen recording captured on a physical iPhone 15 Pro running the latest iOS is attached (72 seconds, two clips joined). It starts with launching the app and shows: the popular course preview without login, the 3D terrain view and virtual hike, login (Kakao Login is used in the recording; Sign in with Apple, Google and email login work the same way), opening a saved plan, the hiking screen with position and progress, saving an offline map, and the account deletion flow (Settings > Account > Delete Account), which deletes the account and returns to the logged-out screen.

2. Purpose and target audience
Trail Studio is a hiking planner for hikers in Korea. Before going to a mountain, users can see the trail drawn on 3D terrain built from satellite imagery and elevation data, walk through it with a virtual hike, and check distance, elevation gain, estimated time and sunset. On the trail, the app shows the planned route, current position, progress, and an off-route alert. It solves a common problem: hikers often cannot tell from a flat map where the steep climbs, ridges and junctions are, or whether they can get down before dark. The target audience is adult hikers in Korea.

3. How to access the main features
- Without logging in: open the Plan tab and tap "인기 코스 미리 보기" (popular course preview). Open any course (for example, Hallasan) to see the 3D terrain and tap the virtual hike button.
- With the demo account: Settings > Log in > Email login, using the demo account provided in App Review Information (appreview@magmacorp.kr). Open a saved plan from the plan list to see the hiking screen with the route, position and progress. Location permission is used only to show the user's position on the planned route.
- Account deletion: Settings > Account > Delete Account.
- No sample files or hardware are required.

4. External services
- Supabase: authentication (email, Sign in with Apple, Google, Kakao) and storage of the user's plans
- Sign in with Apple, Google Sign-In, Kakao Login: account login
- Map and terrain data: OpenFreeMap / OpenStreetMap (base map and trails), Esri World Imagery (satellite imagery), AWS Terrain Tiles (elevation)
- Korea Forest Service and data.go.kr public datasets: mountain and trail information
- Open-Meteo: weather forecast
- The app does not use AI services, ad networks, or payment processors.

5. Regional differences
The app is distributed only in Korea and covers Korean mountains, and its interface is in Korean. Features are the same for all users; there are no region-specific features or content within the app.

6. Regulated industry / third-party material
The app does not operate in a regulated industry. Map, terrain and trail data come from open or public datasets used under their licenses (OpenStreetMap ODbL, Esri attribution terms, Korean public data license). Attributions are shown in Settings.

7. In-App Purchase
There is no In-App Purchase. The app does not sell any content, subscription or feature, and it does not link to or mention external purchasing. During the current beta, every feature is available to all users free of charge. Settings only shows a read-only status label.

Best regards,
Magma (Trail Studio)
