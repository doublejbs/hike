# RIDGELINE 모바일 — 산행 동반 앱 기획

> 상태: 기획 초안 (2026-12-07). 구현 전이며, 아래 "미결정 사항"이 정해지면 단계별 스펙으로 쪼갠다.
> 데스크탑·웹 스펙은 `docs/Spec.md`. 이 문서의 M번호는 모바일 단계, F번호는 기존 기능을 가리킨다.

## 1. 목표

데스크탑·웹에서 세운 계획을 **들고 산에 가는 앱**. 3D 지형·가상 등산 같은 "계획 도구"는 데스크탑·웹이 맡고, 모바일은 현장에서 필요한 것에 집중한다.

- 내 위치가 계획 경로의 어디쯤인지, 남은 거리·오르막·예상 시간, 해 지기 전에 내려올 수 있는지.
- 통신이 끊겨도 지도·등산로·계획이 보인다(오프라인).
- 길을 벗어나면 알려 준다.
- 실제로 걸은 길을 기록하고 계획과 비교한다.

한 줄 요약: **계획은 큰 화면에서, 산에서는 폰으로.**

## 2. 방식 — 웹 + Capacitor

React Native 대신 **기존 웹 앱 코드를 Capacitor로 감싸** iOS·Android 앱을 만든다(2026-12-07 결정, 이전 메모의 RN 계획을 대체).

**고른 이유**

- 이미 웹 빌드(F11)가 있고, 플랫폼 경계가 `HikeApi` 포트/어댑터로 나뉘어 있다(데스크탑: preload, 웹: `WebHikeApi`). 모바일은 세 번째 어댑터(`MobileHikeApi`)를 더하면 된다.
- 지도(MapLibre GL JS)·레이어 코드(`src/renderer/map`)·도메인 로직(`src/shared/domain`)·서버 연동(`src/renderer/cloud`)을 그대로 쓴다. RN이었다면 지도와 화면을 새로 만들어야 했다.
- 현장 기능(GPS·백그라운드 위치·파일 저장·딥링크·공유·진동)은 Capacitor 플러그인으로 네이티브 기능을 부른다.
- 한 코드로 iOS·Android 둘 다 나온다.

**감수하는 점과 대응**

| 걱정 | 대응 |
|---|---|
| WebView 지도 성능(특히 중저가 Android) | 산행 화면은 2D 기본, 3D 지형은 켤 때만. 초기에 실제 기기에서 프레임·배터리 측정(M0 완료 조건). |
| 백그라운드 위치 기록 | 네이티브 플러그인 사용(아래 5절). WebView의 `navigator.geolocation`은 화면이 꺼지면 멈추므로 쓰지 않는다. |
| iOS WebView 저장소(IndexedDB)가 정리될 수 있음 | 오프라인 팩·산행 기록은 네이티브 파일 시스템/SQLite에 둔다. IndexedDB는 조회 캐시만. |
| 앱 심사 "웹사이트를 감싼 앱" 거절(App Store 4.2) | 오프라인·GPS 기록·이탈 알림 등 앱에서만 되는 기능이 핵심이라 해당하지 않도록 기획. |

**플랫폼 순서(가정)**: 코드는 처음부터 둘 다 빌드되게 만들고, 개발 중 확인은 Mac의 iOS 시뮬레이터 → 실제 Android 기기 순. 스토어 출시는 동시를 목표로 하되 한쪽 심사가 늦으면 먼저 된 쪽부터 낸다.

## 3. 범위

### 모바일에서 하는 것

| 영역 | 내용 |
|---|---|
| 로그인 | 데스크탑·웹과 같은 계정(Supabase OAuth). 딥링크로 앱 복귀. |
| 계획 | 계정의 계획 목록·상세 보기, 출발 일시·메모 수정. 경로 자체 편집은 하지 않는다(데스크탑·웹에서). |
| 산 탐색 | 산 검색·즐겨찾기·지도에서 등산로 보기(기존 F1·F17·F18·F19 데이터). "계획 없이 바로 걷기"의 출발점. |
| 산행 준비 | 계획을 골라 **오프라인 팩** 내려받기, 출발 전 날씨·일몰 확인. |
| 산행 모드 | 현재 위치·방향, 경로 진행률, 남은 거리·오르막·예상 도착, 일몰 경고, 경로 이탈 알림. |
| 기록 | 실제 걸은 길을 기록(백그라운드 포함), 일시정지·재개·종료, 통계, GPX 내보내기, 계획과 겹쳐 보기. |
| 안전 | 현재 좌표 크게 보기·복사·공유, 119 전화 버튼. |

### 모바일에서 하지 않는 것 (데스크탑·웹 담당 또는 나중)

- 경로 작성·편집, 가상 등산(플라이스루), 3D 장면 사실감(F9·F10), 현장 사진 탐색(F8).
- **결제**: 앱 안에서 구독을 팔지 않는다(6절).
- 실시간 위치 공유, 다른 사용자와 함께 산행, 워치 앱, 음성 안내.

## 4. 화면 구성

하단 탭 4개. 산행 중에는 산행 화면이 전체를 차지하고 탭을 숨긴다.

1. **계획** — 내 계획 목록(오프라인 팩 받은 것 표시), 계획 상세(지도 미리보기, 거리·오르막·예상 시간·난이도, 날씨·일몰, "오프라인 팩 받기", "산행 시작").
2. **탐색** — 산 검색·즐겨찾기·최근 본 산, 지도에서 등산로·동서트레일 보기, "여기서 기록 시작".
3. **기록** — 지난 산행 기록 목록·상세(지도, 고도 프로파일, 계획 대비).
4. **설정** — 계정, 구독 상태(읽기 전용), 오프라인 팩 관리(용량·삭제), 위치·알림 권한 상태, 단위·화면 꺼짐 방지, 데이터 출처(F16), 개인정보처리방침·이용약관.

**산행 화면**: 지도(내 위치 따라가기·북쪽 고정/진행 방향 전환), 상단에 진행 카드(진행률, 남은 거리·오르막, 예상 도착, 일몰까지 남은 시간), 하단에 기록 버튼(일시정지·종료), 이탈 시 빨간 배너. 장갑 낀 손을 고려해 버튼은 크게(최소 48pt), 햇빛 아래 읽히게 대비를 높인다(다크 모드 유지, 필요하면 고대비 옵션).

## 5. 핵심 기능 상세

### 5.1 위치

- 네이티브 위치 플러그인으로 받는다. 후보: `@capacitor-community/background-geolocation`(무료, 단순) 또는 Transistorsoft `background-geolocation`(유료, 배터리 최적화·안정성 좋음). M0에서 두 기기로 비교 후 결정.
- 산행 모드 중에만 켠다. 화면이 꺼져도 기록이 이어진다(iOS 백그라운드 위치 모드, Android 포그라운드 서비스 + 상단 알림).
- 권한 요청은 "산행 시작"을 누를 때 한 번에 하지 않고 단계적으로: 먼저 "앱 사용 중" 위치, 기록을 시작할 때 백그라운드가 필요하다는 설명 후 "항상". 거부해도 화면이 켜져 있는 동안의 위치 표시는 된다.
- 정확도가 나쁜 점(예: 수평 오차 50 m 초과)과 튀는 점(직전 점 대비 비현실적 속도)은 기록·진행률 계산에서 거른다.

### 5.2 경로 진행률·이탈

- 현재 위치를 계획 경로에 투영해(기존 `GeoMath.projectOntoSegment` 활용) 경로상 위치를 구한다. 경로가 겹치거나 왕복하는 구간이 있으므로 직전 진행 위치 근처를 우선한다(뒤로 크게 건너뛰지 않게).
- 남은 거리·오르막은 계획 경로(고도 포함 `path`)에서 계산하고, 예상 도착은 기존 `HikingTime`(Tobler)으로 남은 구간을 다시 계산한다. 실제 걸은 속도를 반영하는 보정은 나중.
- **이탈**: 경로에서 50 m 이상 떨어진 상태가 30초 넘게 이어지면 진동 + 로컬 알림 + 배너. 다시 들어오면 해제. 기준값은 설정에서 조정 가능(30/50/100 m).
- **일몰 경고**: 기존 `DaylightPlanner`로 예상 도착 시각과 일몰을 비교해, 일몰 전에 내려오지 못할 것 같으면(여유 30분 미만) 경고.

### 5.3 오프라인 팩

계획 하나를 산에서 통신 없이 쓰기 위해 미리 받는 묶음.

| 내용 | 출처 | 비고 |
|---|---|---|
| 계획(경로·경유점·통계) | 계정 데이터 | 로컬 DB에 복사 |
| 등산로·POI | F17 자체 등산로 타일 | 경로 주변 칸만 |
| 기본 지도(지형·지명) | **자체 호스팅 벡터 지도**(OSM 기반, 한국 범위) | 미결정 1 |
| 음영(hillshade) | DEM 타일(Terrarium) | 저줌만, 선택 |
| 일출·일몰 | suncalc | 로컬 계산이라 받을 것 없음 |
| 날씨 | Open-Meteo | 받은 시점 예보를 저장, "○시 기준" 표시 |

- 범위: 경로에서 양쪽 2 km 버퍼, 줌 10–16. 받기 전에 예상 용량을 보여 주고, 팩 하나 상한(예: 200 MB)을 넘으면 줌을 낮춘다.
- 저장: 네이티브 파일 시스템(타일)과 SQLite(계획·메타데이터). MapLibre에는 `addProtocol`로 만든 로컬 프로토콜(`offline://…`)로 타일을 넘긴다. 받는 중 끊기면 이어 받기.
- 위성영상(Esri World Imagery)은 대량 내려받기·오프라인 저장이 이용 조건상 문제될 수 있어 **오프라인 팩에 넣지 않는다**(온라인일 때만 표시).
- 팩 목록·용량·갱신일을 설정에서 관리. 등산로 데이터가 갱신되면(F17 매니페스트) "업데이트 있음" 표시.

### 5.4 산행 기록

- 기록 단위: 시작·종료 시각, 점 목록(위도·경도·고도·시각·정확도), 일시정지 구간, 연결된 계획 id(없을 수 있음).
- 고도는 GPS 고도가 부정확하므로 통계에는 DEM 고도(기존 `ElevationSampler`, F4 DEM 보정 포함)를 우선 쓰고, 오프라인이면 GPS 고도로 임시 계산 후 온라인이 되면 다시 계산한다.
- 기록은 **먼저 기기에 저장**하고(앱이 죽어도 잃지 않게 점을 주기적으로 기록), 종료 후 통계·GPX 내보내기(공유 시트).
- 서버 업로드(`hike_records` 테이블 — 7절)는 **미결정 3(위치정보법)** 이 정리된 뒤에 켠다. 그 전에는 기기에만 저장.

### 5.5 로그인

- 기존 PKCE 흐름 그대로, 인가 화면은 앱 안 브라우저 시트(M0: iOS SFSafariViewController, Android Custom Tabs — 나중에 iOS `ASWebAuthenticationSession` 검토)로 열고 딥링크 `ridgeline://auth/callback`(또는 Universal Link/App Link)으로 돌아온다. `HikeApi.beginOAuth`의 모바일 구현이 콜백 URL을 돌려준다(데스크탑 루프백과 같은 계약).
- **Sign in with Apple 추가 필요**: iOS 앱이 Google·Kakao 같은 외부 소셜 로그인을 쓰면 Apple 심사 지침상 Apple 로그인(또는 같은 수준의 개인정보 보호 로그인)도 제공해야 한다. Supabase Apple 공급자 설정 + `AuthProvider` enum에 추가. 웹·데스크탑에도 같이 노출할지는 선택.
- **오프라인과 세션**: 산에서는 토큰 갱신이 실패한다. 네트워크 오류는 로그아웃 사유가 아니다(기존 규칙: "인증 만료로 분류된 응답"만 로그아웃). 세션이 만료된 채 오프라인이어도 그 계정의 오프라인 팩·진행 중 기록은 계속 쓸 수 있고, 온라인이 되면 다시 로그인을 요구한다. 로컬 데이터는 사용자 id별로 나눠 두어, 다른 계정으로 로그인하면 보이지 않게 한다.

## 6. 구독(Ridgeline Plus) — 앱에선 결제하지 않음

- 데스크탑과 같은 방식: 구독 상태만 읽고, 앱 안에 결제 버튼·가격·웹 결제로 가는 링크·"웹에서 구독하세요" 같은 안내를 **두지 않는다**(스토어의 외부 결제 유도 금지 규정). 웹에서 구독한 계정이면 모바일에서도 풀린다.
- 잠긴 기능 자리에는 "Plus 전용" 표시만 한다(구독 버튼 없음).
- 모바일에서 무엇을 Plus로 묶을지는 미결정 2.
- 나중에 스토어 인앱결제를 넣을 수 있게 구독 상태 판정(`Entitlement`)은 출처(토스/스토어)를 몰라도 되게 유지한다.

## 7. 구조

기존 규칙(PascalCase, `index.ts` 금지, re-export 금지, 화살표 함수, string enum)을 따른다.

```
capacitor.config.ts           # appId, webDir: dist-mobile (딥링크 스킴은 Info.plist·AndroidManifest.xml)
vite.mobile.config.ts         # 모바일 빌드 → dist-mobile/
ios/, android/                # Capacitor 네이티브 프로젝트 (커밋)
src/
  mobile/                     # 모바일 진입점·어댑터 (웹의 src/web과 같은 자리)
    index.html, style/        # Mobile.css(모바일 화면), MobilePlatform.css(시작 전 배경)
    MobileRenderer.tsx        # 시작: MobileHikeApi 주입 후 MobileAppRoot(스타일·MobileApp) 마운트
    MobileAppRoot.tsx, MobileApp.tsx   # 앱 게이트(설정 안내 → 확인 중 → 로그인 → MobileShellView)
    MobileHikeApi.ts          # HikeApi 구현 — HTTP·캐시·저장소는 웹 어댑터(BrowserStorage) 재사용, GPX·외부 링크·로그인만 모바일 구현
    MobileHikeApiParts.ts     # 읽기 전용 결제·미지원 GPX·공개 웹 주소(VITE_PUBLIC_SITE_URL) 링크
    DeepLinkOAuthAdapter.ts   # 로그인 시트(Browser.open) + 딥링크 콜백
    map/                      # MobileMapStyle(2D 스타일), useMobilePlanMap(계획 상세 지도)
    model/                    # MobileTab, MobileTabItem, MobilePlanListStatus
    util/                     # 순수 함수: MobilePlanSummary(목록 행), MobilePlanDetail(상세 통계·경계), MobileRouteStats(경로 통계 공용),
                              #   MobilePlanListState, MobileSubscriptionLabel
    ui/                       # 모바일 화면 (*View.tsx + use*State.ts)
      plans/                  # 계획 탭·목록(MobilePlanListView)·상세·지도
      settings/               # 설정 탭과 묶음 뷰(계정·구독·데이터 출처·정책·앱 정보)
      shell/                  # 셸(탭 내용 + 하단 탭 + 토스트)
    # 이후 단계에서 더한다 (예정)
    ShareFileAdapter.ts       # GPX 내보내기(공유 시트)·가져오기(파일 선택) — M3
    LocationAdapter.ts        # 위치 플러그인 → LocationPort
    OfflinePackStore.ts       # 타일 파일·SQLite 저장, addProtocol 연결
    TrackStore.ts             # 기록 로컬 저장
  shared/
    port/LocationPort.ts, OfflinePackPort.ts, TrackRepository.ts
    domain/field/             # 순수 로직 (테스트 대상)
      RouteProgress.ts        # 경로 투영·진행률·남은 거리/오르막
      OffRouteDetector.ts     # 이탈 판정(거리·지속 시간·해제)
      LocationFilter.ts       # 정확도·속도 기반 점 거르기
      TrackStats.ts           # 기록 통계(거리·시간·이동/정지 시간·오르막)
      OfflinePackPlanner.ts   # 경로 버퍼 → 타일 목록·예상 용량·줌 조정
      SunsetRisk.ts           # 예상 도착 vs 일몰 판정
```

- 렌더러 공용 부분(지도 스타일·레이어·스토어·서비스·cloud)은 `src/renderer`에서 그대로 import 한다. 모바일 화면이 데스크탑 전용 UI(타이틀바, 넓은 패널)를 끌고 오지 않도록, 필요해지면 공용 부분을 `src/renderer` 안에서 화면과 분리한다.
- 서버: 새 마이그레이션 `hike_records`(`(user_id, id)`, `data jsonb`, `plan_id`, `started_at`, `ended_at`, 크기·개수 제한, RLS 동일). Supabase Auth 리디렉트 허용 목록에 딥링크 추가. Apple 공급자.
- CSP: 앱 내 출처는 `capacitor://localhost`(iOS)·`https://localhost`(Android). 웹 CSP를 바탕으로 로컬 타일 프로토콜을 더한다. 공개 API의 CORS가 이 출처를 받아 주는지 M0에서 확인(안 되면 해당 호출만 네이티브 HTTP로).

## 8. 단계

| 단계 | 내용 | 완료 조건 |
|---|---|---|
| **M0 기반** | Capacitor 셋업, 모바일 빌드, `MobileHikeApi`, 딥링크 로그인(+Apple), 계획 목록 읽기, 지도 표시 | iOS 시뮬레이터·Android 기기에서 로그인 → 계획 지도 표시. 중저가 Android에서 지도 성능·CORS 확인 |
| **M1 산행 모드(온라인)** | 현재 위치, 진행률, 남은 거리·오르막·예상 도착, 일몰 경고, 이탈 알림 | 실제 산책로에서 진행률·이탈 알림 확인 |
| **M2 오프라인** | 오프라인 팩(계획·등산로·기본 지도·날씨 스냅숏), 팩 관리 | 비행기 모드에서 계획 열기 → 산행 모드 동작 |
| **M3 기록** | 백그라운드 위치 기록, 통계, GPX, 계획 대비 보기 | 화면 끈 채 1시간 기록 시 끊김 없음, 배터리 소모 측정 |
| **M4 출시** | 아이콘·스플래시, 권한 설명 문구, 개인정보 라벨(위치), 개인정보처리방침 갱신, 스토어 등록 | 양 스토어 심사 통과 |
| M5 (나중) | 기록 서버 업로드·데스크탑에서 보기, 실제 속도 반영 예상 시간 | 미결정 3 해결 후 |

## 9. 미결정 사항

1. **오프라인 기본 지도 출처** — OpenFreeMap 공용 서버에서 대량으로 받는 것은 부담을 줄 수 있어, 한국 범위 OSM 벡터 지도를 직접 만들어(예: PMTiles 한 파일) 등산로 타일처럼 호스팅하는 안이 유력. 호스팅 위치·비용을 정해야 한다.
2. **무료/Plus 구분** — 예: 오프라인 팩 무료 1개·Plus 무제한, 기록은 무료, 이탈 알림 무료(안전 기능은 막지 않는 쪽 권장).
3. **위치정보법** — 개인 위치를 서버에 저장(기록 업로드)하면 위치기반서비스사업 신고·위치정보 이용약관 동의 등이 필요할 수 있다. 기기 안에서만 쓰는 M0–M3는 영향이 적지만, M5 전에 확인 필요.
4. **로그인 공급자** — Apple 로그인 추가(iOS 필수 가능성 높음). 웹·데스크탑에도 노출할지.
5. **앱 정보** — 앱 이름(Ridgeline), 번들 id(예: `com.ridgeline.app`), 딥링크 스킴, 아이콘.
6. **스토어 계정** — Apple Developer Program(연간 유료)·Google Play Console(1회 등록비) 가입은 사용자가 직접.
7. **동서트레일 데이터** — 숲나들e 이용 조건 확인(F19)이 끝나야 앱 번들에 넣어 배포할 수 있다.

## 10. 검증 계획

- 순수 로직(`src/shared/domain/field`)은 데스크탑과 같은 방식으로 vitest 테스트(투영·진행률, 이탈 지속 시간·해제, 점 거르기, 기록 통계, 타일 목록·용량, 일몰 판정).
- 기기 확인: iOS 시뮬레이터(위치 시뮬레이션 GPX 재생)와 실제 Android 기기. 산행 시나리오는 GPX 재생으로 반복 확인하고, 단계마다 한 번은 실제로 걸어 본다.
- 배터리: 1시간 기록 시 소모량을 단계 M3 완료 조건으로 기록.

## 11. M0 상세 스펙 — 기반

목표: iOS·Android 앱이 빌드되고, 로그인 → 내 계획 목록 → 계획을 지도에 띄우기까지 된다. 산행·오프라인·기록 기능은 없다.

### 11.1 앱 정보 (임시값 — 미결정 5가 정해지면 바꾼다)

| 항목 | 값 |
|---|---|
| 앱 이름 | `Ridgeline` |
| appId(번들 id·패키지명) | `com.ridgeline.app` |
| 딥링크 스킴 | `ridgeline` |
| 로그인 redirect URL | `ridgeline://auth/callback` (Supabase Redirect URLs에 추가 — `docs/ServerSetup.md`) |

### 11.2 빌드·셸

- 의존성: `@capacitor/core`, `@capacitor/app`(딥링크 수신), `@capacitor/browser`(로그인 시트), 개발용 `@capacitor/cli`·`@capacitor/ios`·`@capacitor/android`.
- `capacitor.config.ts`: appId·appName 위 값, `webDir: 'dist-mobile'`. `ios/`·`android/` 네이티브 프로젝트를 만들어 커밋한다(빌드 산출물·Pods·`.gradle` 등은 각 프로젝트 `.gitignore`로 제외).
- iOS `Info.plist`에 URL 스킴 `ridgeline`, Android `AndroidManifest.xml`의 메인 액티비티에 `ridgeline://auth` intent-filter(`VIEW`, `DEFAULT`, `BROWSABLE`).
- `vite.mobile.config.ts`: root `src/mobile`, 출력 `dist-mobile/`, base `./`, 별칭 `@shared`·`@renderer`·`@web`·`@mobile`. 웹과 같은 `assertClientSafeCloudEnv`로 비밀 키가 있으면 빌드 실패. index.html에 모바일 CSP meta를 넣는다.
- npm 스크립트: `build:mobile`(vite 빌드), `mobile:sync`(`build:mobile` 후 `cap sync`), `mobile:ios`·`mobile:android`(`cap open`). 기존 `build:web`·데스크탑 빌드는 바뀌지 않는다.
- tsconfig·eslint가 `src/mobile`도 검사한다. `src/mobile`에서도 `electron`·`node:*` import 금지(웹과 같은 규칙).

### 11.3 MobileHikeApi

`HikeApi`를 구현한다. 데이터 조회·캐시·로컬 계획 저장소는 웹 어댑터(`BrowserHttpAdapter`, IndexedDB 캐시·계획 저장소, 메모리 대체)를 그대로 쓴다.

| 메서드 | 모바일 동작 |
|---|---|
| 데이터 조회 | 웹과 같은 공용 게이트웨이. 국내 등산로 타일 주소는 페이지 주소가 아니라 `VITE_PUBLIC_SITE_URL`로 만든다(데스크탑과 같은 `buildTrailTileBaseUrl`). Overpass 미러는 웹 목록. |
| `getOAuthRedirectUrl` | `ridgeline://auth/callback` |
| `beginOAuth` | 아래 11.4 |
| `exportGpx`·`importGpx` | M0에서는 지원하지 않음 — "모바일 앱에서는 아직 지원하지 않습니다." 로 reject (M3에서 공유 시트로) |
| `openExternal` | 데스크탑·웹과 같은 URL 검증 후 `Browser.open` |
| `getPrivacyPolicyUrl`·`getTermsUrl` | `VITE_PUBLIC_SITE_URL` 기준(데스크탑과 같은 함수) |
| `getBillingCheckout` | 읽기 전용, 외부 구독 주소 없음(`isReady` false) — 앱 안 결제·외부 결제 안내 없음 |
| `requestBillingAuth` | 데스크탑과 같이 거부 |

### 11.4 딥링크 로그인

- `beginOAuth(authorizeUrl)`: 기존 `validateAuthorizeUrl`로 검증 → 앱 URL 수신 리스너 등록 → `Browser.open`(iOS SFSafariViewController, Android Custom Tabs).
- 수신한 URL이 `ridgeline://auth/callback`으로 시작하고(쿼리 앞까지 정확히 일치) 8192자 이하면 로그인 시트를 닫고 그 URL로 resolve. 그 밖의 URL은 무시한다.
- 사용자가 시트를 닫으면(`browserFinished`) 800 ms(`BROWSER_FINISHED_GRACE_MS`) 더 기다린 뒤 null로 resolve(취소) — Android는 시트가 먼저 닫히고 콜백이 뒤따라 오기도 하므로 그 사이 온 콜백이 이긴다. 5분 안에 콜백이 없으면 시트를 닫고 null(데스크탑 3분보다 긴 것은 휴대폰에서 계정 선택·2단계 인증이 끼는 일이 많아서).
- 시트 닫기·시간 초과(null)는 `AuthService`에서 안내 문구 없이 취소로 끝난다(데스크탑 루프백의 시간 초과는 기존 안내 유지).
- 새 `beginOAuth`는 이전 대기를 null로 끝낸다. 끝나면 리스너를 모두 해제한다. 한 대기가 두 번 resolve되지 않는다.
- `AuthService`: redirect URL이 데스크탑 루프백 **또는 모바일 딥링크**이면 "앱으로 돌아오는 로그인"으로 본다 — 흐름 id를 sessionStorage에 남기지 않고, 진행 안내는 "브라우저에서 로그인을 마치면 자동으로 돌아옵니다."
- M0의 알려진 제한:
  - 콜드 스타트 딥링크(로그인 중 앱이 종료된 뒤 콜백으로 다시 열림)는 처리하지 않는다 — 다시 로그인한다.
  - Android 하드웨어 뒤로 버튼은 아직 처리하지 않는다(M1).
  - `VITE_AUTH_PROVIDERS`에 `apple`을 넣으면 데스크탑·웹 로그인 화면에도 Apple 버튼이 보인다.
- 공급자: `AuthProvider`에 `apple` 추가(`VITE_AUTH_PROVIDERS` 허용값, 라벨 "Apple"). 실제 사용은 Supabase Apple 공급자 설정 후.

### 11.5 모바일 화면

- 앱 게이트는 데스크탑·웹과 같다(설정 안내 → 확인 중 → 로그인 → 본 화면). 로그인 화면·설정 안내·대기 화면 컴포넌트를 재사용하고, 본 화면만 모바일 셸(`MobileShellView`)로 바꾼다. 계정이 바뀌면 사용자 id를 key로 새로 마운트.
- 하단 탭(M0): **계획**, **설정**. 탐색·기록 탭은 해당 단계에서 추가한다.
- **계획 탭**: 마운트 시 기존 `refreshPlans()`로 계정 계획을 불러온다. 목록 행: 계획 이름, 산 이름, 거리·오르막(기존 `RouteStats` 계산), 수정일. 불러오는 중·빈 목록·실패(다시 시도 버튼) 상태. 행을 누르면 계획 상세. 앱이 다시 앞으로 오거나(visibilitychange) 계획 탭을 누르면 다시 불러온다 — 마지막으로 불러온 뒤 30초가 지났을 때만.
- **계획 상세**: 뒤로 버튼, 이름, 통계(거리·오르막·내리막·예상 시간 — 기존 계산 재사용, 출발 일시 기준), 지도(MapLibre, 2D, 위성+지명 기본 지도는 기존 `createBaseStyle` 재사용, 경로 선은 기존 경로 스타일 값)로 경로 전체가 보이게 맞춘다. 지도는 상세 화면에서만 만들고 나가면 제거한다.
- **설정 탭**: 계정(표시 이름·이메일, 로그아웃 — 기존 로그아웃 흐름), 구독 상태(읽기 전용: "Ridgeline Plus 이용 중"/"무료" — 결제·외부 결제 링크 없음), 데이터 출처(F16 목록 재사용), 개인정보처리방침·이용약관 링크, 앱 버전.
- 토스트: 공용 서비스가 띄우는 토스트(`ToastStackView`, `Toast.css` 공용)를 셸에 그린다 — 하단 탭 위, 안전 영역 안.
- 레이아웃: 세로 화면 기준, 안전 영역(`env(safe-area-inset-*)`) 반영, 터치 대상 최소 44pt, 다크 테마 토큰 재사용. 데스크탑 타이틀바·패널 CSS를 불러오지 않는다.

### 11.6 M0 테스트

- 딥링크 로그인 어댑터: 정상 콜백 resolve·시트 닫기, 다른 URL 무시, 접두사만 비슷한 URL(`ridgeline://auth/callbackx`, `ridgeline://evil/auth/callback`) 무시, 8192자 초과 무시, 시트 닫힘 → 유예 800 ms 뒤 null, 시트 닫힘 직후 온 콜백은 resolve, 5분 → null, 새 시도가 이전 시도를 null로 끝냄, 리스너 해제, 잘못된 인가 URL 거부(브라우저를 열지 않음).
- `AuthService`: 모바일 redirect면 흐름 id 저장 안 함·`isAwaitingBrowser` true, beginOAuth null이면 안내 없는 취소(데스크탑은 시간 초과 안내).
- `MobileHikeApi`: 리디렉트 URL, GPX 미지원 메시지, 결제 읽기 전용, 등산로 타일·개인정보처리방침 주소가 `VITE_PUBLIC_SITE_URL`에서 만들어짐.
- `AuthProvider` apple 파싱.
- 모바일 CSP: 웹 CSP에서 토스 결제(script-src·frame-src·connect-src)를 뺀 허용 대상 + Supabase origin + 공개 웹 origin(등산로 타일). 웹 CSP 문자열은 바뀌지 않는다.
- 계획 목록 행 요약 문구(거리·오르막·수정일 형식) 순수 함수.

### 11.7 M0 확인

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:web`, `npm run build:mobile`, `npx cap sync` 통과.
- iOS 시뮬레이터에서 앱 실행 → 로그인 화면 → (Supabase에 redirect URL 등록 후) 로그인 → 계획 목록 → 상세 지도. 등록 전이면 로그인 화면까지 확인.
- Android는 `cap sync` 후 Gradle 빌드(`assembleDebug`) 통과까지. 실제 기기 확인은 사용자 기기로.
