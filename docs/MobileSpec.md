# TRAIL STUDIO 모바일 — 산행 동반 앱 기획

> 상태: M0·M1·M3 구현, M2 오프라인 팩 구현(F32, 2026-12-09 — 17절). 걸은 길 기록은 하지 않기로 결정(1절) — M3는 계획 GPX 내보내기로 축소.
> 데스크탑·웹 스펙은 `docs/Spec.md`. 이 문서의 M번호는 모바일 단계, F번호는 기존 기능을 가리킨다.

## 1. 목표

데스크탑·웹에서 세운 계획을 **들고 산에 가는 앱**. 3D 지형·가상 등산 같은 "계획 도구"는 데스크탑·웹이 맡고, 모바일은 현장에서 필요한 것에 집중한다.

- 내 위치가 계획 경로의 어디쯤인지, 남은 거리·오르막·예상 시간, 해 지기 전에 내려올 수 있는지.
- 통신이 끊겨도 지도·등산로·계획이 보인다(오프라인).
- 길을 벗어나면 알려 준다.
- 계획 경로를 GPX로 내보내 다른 기기·앱(시계, 기록 앱)에서 쓸 수 있다.

**걸은 길 기록은 하지 않는다**(2026-12-07 결정). 모바일은 "지금 계획 경로 어디쯤인가"를 확인하는 용도에 집중한다. 기록이 필요하면 GPX를 다른 기록 앱에 넣어 쓴다. 이 결정으로 백그라운드 위치(iOS "항상 허용"·백그라운드 모드, Android 포그라운드 서비스), 기기 내 기록 저장·복구가 모두 빠진다.

한 줄 요약: **계획은 큰 화면에서, 산에서는 폰으로.**

## 2. 방식 — 웹 + Capacitor

React Native 대신 **기존 웹 앱 코드를 Capacitor로 감싸** iOS·Android 앱을 만든다(2026-12-07 결정, 이전 메모의 RN 계획을 대체).

**고른 이유**

- 이미 웹 빌드(F11)가 있고, 플랫폼 경계가 `HikeApi` 포트/어댑터로 나뉘어 있다(데스크탑: preload, 웹: `WebHikeApi`). 모바일은 세 번째 어댑터(`MobileHikeApi`)를 더하면 된다.
- 지도(MapLibre GL JS)·레이어 코드(`src/renderer/map`)·도메인 로직(`src/shared/domain`)·서버 연동(`src/renderer/cloud`)을 그대로 쓴다. RN이었다면 지도와 화면을 새로 만들어야 했다.
- 현장 기능(GPS·파일 저장·딥링크·공유·진동)은 Capacitor 플러그인으로 네이티브 기능을 부른다.
- 한 코드로 iOS·Android 둘 다 나온다.

**감수하는 점과 대응**

| 걱정 | 대응 |
|---|---|
| WebView 지도 성능(특히 중저가 Android) | 산행 화면은 2D 기본, 3D 지형은 켤 때만(15절). 초기에 실제 기기에서 프레임·배터리 측정(M0 완료 조건). |
| 화면이 꺼지면 위치가 멈춤 | 기록을 하지 않으므로 백그라운드 위치는 쓰지 않는다. 산행 화면에서는 화면 꺼짐 방지를 켜고, 위치는 네이티브 플러그인(`@capacitor/geolocation`)으로 받는다. |
| iOS WebView 저장소(IndexedDB)가 정리될 수 있음 | 오프라인 팩은 네이티브 파일 시스템/SQLite에 둔다. IndexedDB는 조회 캐시만. |
| 앱 심사 "웹사이트를 감싼 앱" 거절(App Store 4.2) | 오프라인 지도·현재 위치 기반 진행률·경로 이탈 진동 알림·화면 꺼짐 방지 등 앱에서만 되는 기능이 핵심이라 해당하지 않도록 기획. |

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
| GPX 내보내기 | 계획 경로(경유점 포함)를 GPX 파일로 만들어 공유 시트로 내보낸다. 걸은 길 기록은 하지 않는다(1절). |
| 안전 | 현재 좌표 크게 보기·복사·공유, 119 전화 버튼. |

### 모바일에서 하지 않는 것 (데스크탑·웹 담당 또는 나중)

- 경로 작성·편집, 가상 등산(플라이스루), 3D 장면 사실감(F9·F10), 현장 사진 탐색(F8).
- **결제**: 앱 안에서 구독을 팔지 않는다(6절).
- 걸은 길 기록·통계·기록 목록, 백그라운드 위치(화면이 꺼진 동안의 위치·이탈 알림).
- 실시간 위치 공유, 다른 사용자와 함께 산행, 워치 앱, 음성 안내.

## 4. 화면 구성

하단 탭 3개. 계획 상세는 현재 위치 화면을 겸하며 전체를 차지하고 탭을 숨긴다(14절).

1. **계획** — 내 계획 목록(오프라인 팩 받은 것 표시), 계획 상세(지도 미리보기, 거리·오르막·예상 시간·난이도, 날씨·일몰, "오프라인 팩 받기", "GPX 내보내기"). 상세를 열면 바로 현재 위치·진행률을 보여 준다("산행 시작" 없음 — 14절).
2. **탐색** — 산 검색·즐겨찾기·최근 본 산, 지도에서 등산로·동서트레일 보기.
3. **설정** — 계정, 구독 상태(읽기 전용), 오프라인 팩 관리(용량·삭제), 위치·알림 권한 상태, 단위·화면 꺼짐 방지, 데이터 출처(F16), 개인정보처리방침·이용약관.

**계획 상세(현재 위치 화면)**: 지도(내 위치 따라가기·북쪽 고정/진행 방향 전환), 왼쪽 위 "‹ 목록"·계획 이름, 하단에 정보 덩어리(배너·진행 카드 또는 계획 요약·고도 그래프·이탈 기준·GPX 내보내기 — 12.6·14.1), 이탈 시 빨간 배너. 장갑 낀 손을 고려해 버튼은 크게(최소 48pt), 햇빛 아래 읽히게 대비를 높인다(다크 모드 유지, 필요하면 고대비 옵션).

## 5. 핵심 기능 상세

### 5.1 위치

- `@capacitor/geolocation`으로 받는다(12.1). 계획 상세가 열려 있는 동안만 켠다(전경 전용 — 백그라운드 위치·"항상 허용"은 쓰지 않는다).
- 권한은 계획 상세를 처음 열 때 "앱을 사용하는 동안" 위치만 요청한다(14.1).
- 정확도가 나쁜 점(수평 오차 50 m 초과)과 튀는 점(직전 점 대비 비현실적 속도)은 진행률 계산에서 거른다(12.2).

### 5.2 경로 진행률·이탈

- 현재 위치를 계획 경로에 투영해(기존 `GeoMath.projectOntoSegment` 활용) 경로상 위치를 구한다. 경로가 겹치거나 왕복하는 구간이 있으므로 직전 진행 위치 근처를 우선한다(뒤로 크게 건너뛰지 않게).
- 남은 거리·오르막은 계획 경로(고도 포함 `path`)에서 계산하고, 예상 도착은 기존 `HikingTime`(Tobler)으로 남은 구간을 다시 계산한다. 실제 걸은 속도를 반영하는 보정은 나중.
- **이탈**: 경로에서 50 m 이상 떨어진 상태가 30초 넘게 이어지면 진동 + 배너(화면이 켜져 있을 때만 — 로컬 알림 없음). 다시 들어오면 해제. 기준값은 설정에서 조정 가능(30/50/100 m).
- **일몰 경고**: 기존 `DaylightPlanner`로 예상 도착 시각과 일몰을 비교해, 일몰 전에 내려오지 못할 것 같으면(여유 30분 미만) 경고.

### 5.3 오프라인 팩

계획 하나를 산에서 통신 없이 쓰기 위해 미리 받는 묶음. **Plus 전용**(F32, 2026-12-09 결정 — 상세는 17절).

| 내용 | 출처 | 비고 |
|---|---|---|
| 계획(경로·경유점·통계) | 계정 데이터 | 받은 시점 복사본을 팩 매니페스트(JSON)에 |
| 기본 지도(지형·지명) | **OpenFreeMap 공개 인스턴스**(OSM 벡터 타일) | 경로 주변 타일만, 줌 10–14 (미결정 1 → 결정) |
| 음영(hillshade)·3D 지형 | DEM 타일(Terrarium) | 같은 범위, 줌 10–12 |
| 글리프 | MapLibre 데모 글리프 | 라틴 `0-255`만, 팩끼리 공용 — 한글은 로컬 폰트 |
| 일출·일몰 | suncalc | 로컬 계산이라 받을 것 없음 |

- 범위: 경로에서 양쪽 2 km 버퍼, 줌 10–14(OpenFreeMap 최대 줌 — 그 이상은 과확대). 팩 하나 벡터 + DEM 2,000장 상한 — 넘으면 최대 줌을 14 → 13 → 12…로 낮춘다. 받기 전에 "지도 타일 약 N장"을 보이고, 용량은 받은 뒤 실제 바이트 합으로 보인다.
- 저장: 네이티브 파일 시스템(`@capacitor/filesystem` 앱 데이터 폴더 `offline-packs/`)에 타일 파일과 매니페스트(JSON). SQLite는 쓰지 않는다. MapLibre에는 `addProtocol`로 만든 로컬 우선 프로토콜(`trailpack://…`)로 넘긴다. 받는 중 끊기면 이어 받기.
- 위성영상(Esri World Imagery)은 대량 내려받기·오프라인 저장이 이용 조건상 문제될 수 있어 **오프라인 팩에 넣지 않는다**(온라인일 때만 표시 — 오프라인이면 일반 지도로 바꾼다).
- 등산로·POI·날씨는 지금 모바일 화면이 그리지 않으므로 이번 범위에서 넣지 않는다(17절 범위 밖).
- 팩 목록·용량·저장일을 설정에서 관리(삭제).

### 5.4 GPX 내보내기

- 계획 상세에서 "GPX 내보내기"를 누르면 계획 경로를 GPX 1.1 파일로 만들어 공유 시트(`@capacitor/share` + 파일 저장 `@capacitor/filesystem`)로 내보낸다. 파일 이름은 계획 이름 기반.
- 내용: 경로는 `<trk>`(점마다 위도·경도·고도), 경유점은 `<wpt>`(계획 경유점에 이름이 없어 이름 없음). 데스크탑·웹에 GPX 내보내기가 있으면 같은 생성 코드를 공용(`src/shared`)으로 옮겨 쓴다.
- 오프라인에서도 동작한다(계획 데이터가 기기에 있으면).
- 걸은 길 기록은 하지 않으므로 기록 GPX는 없다.

### 5.5 로그인

- 기존 PKCE 흐름 그대로, 인가 화면은 앱 안 브라우저 시트(M0: iOS SFSafariViewController, Android Custom Tabs — 나중에 iOS `ASWebAuthenticationSession` 검토)로 열고 딥링크 `trailstudio://auth/callback`(또는 Universal Link/App Link)으로 돌아온다. `HikeApi.beginOAuth`의 모바일 구현이 콜백 URL을 돌려준다(데스크탑 루프백과 같은 계약).
- **Sign in with Apple 추가 필요**: iOS 앱이 Google·Kakao 같은 외부 소셜 로그인을 쓰면 Apple 심사 지침상 Apple 로그인(또는 같은 수준의 개인정보 보호 로그인)도 제공해야 한다. Supabase Apple 공급자 설정 + `AuthProvider` enum에 추가. 웹·데스크탑에도 같이 노출할지는 선택.
- **오프라인과 세션**: 산에서는 토큰 갱신이 실패한다. 네트워크 오류는 로그아웃 사유가 아니다(기존 규칙: "인증 만료로 분류된 응답"만 로그아웃). 세션이 만료된 채 오프라인이어도 그 계정의 오프라인 팩은 계속 쓸 수 있고, 온라인이 되면 다시 로그인을 요구한다. 로컬 데이터는 사용자 id별로 나눠 두어, 다른 계정으로 로그인하면 보이지 않게 한다.

## 6. 구독(Trail Studio Plus) — 앱에선 결제하지 않음

- 데스크탑과 같은 방식: 구독 상태만 읽고, 앱 안에 결제 버튼·가격·웹 결제로 가는 링크·"웹에서 구독하세요" 같은 안내를 **두지 않는다**(스토어의 외부 결제 유도 금지 규정). 웹에서 구독한 계정이면 모바일에서도 풀린다.
- 잠긴 기능 자리에는 "Plus 전용" 표시만 한다(구독 버튼 없음).
- 모바일에서 무엇을 Plus로 묶을지는 미결정 2.
- 나중에 스토어 인앱결제를 넣을 수 있게 구독 상태 판정(`Entitlement`)은 출처(포트원/스토어)를 몰라도 되게 유지한다.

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
    MobileHikeApiParts.ts     # 읽기 전용 결제·GPX 내보내기(공유 시트)·공개 웹 주소(VITE_PUBLIC_SITE_URL) 링크
    DeepLinkOAuthAdapter.ts   # 로그인 시트(Browser.open) + 딥링크 콜백
    LocationAdapter.ts        # @capacitor/geolocation → LocationPort (권한 결과·오류 종류만 넘김, Position → LocationFix)
    HapticsAdapter.ts         # @capacitor/haptics → HapticsPort (경고 진동)
    KeepAwakeAdapter.ts       # @capacitor-community/keep-awake → KeepAwakePort
    HikingDeviceAdapter.ts    # 계획 상세(현재 위치 화면)용 실제 기기 기능 묶음 (셸이 한 번 만들어 주입)
    port/                     # 플랫폼 타입 없는 기기 기능 포트: LocationPort, HapticsPort, KeepAwakePort, HikingDevicePorts
    map/                      # MobileMapStyle(지형 뺀 스타일), MobileMapSetup(지도 생성·경로 선·2D/3D 제스처·지형 켜기 공용),
                              #   useMobileHikingMap(계획 상세 지도 — 경로 맞춤·내 위치·정확도 원·따라가기·회전·2D/3D 전환)
    model/                    # MobileTab, MobileTabItem, MobilePlanListStatus, HikingOverlay, HikingLocationStatus,
                              #   HikingBannerTone, HikingBannerKind, LocationPermissionResult, LocationWatchErrorKind,
                              #   MobileBackAction, MobileMapSourceId, MobileMapLayerId, HikingBottomCard, HikingCameraMode, MobileMapViewMode
    util/                     # 순수 함수: MobilePlanSummary(목록 행), MobilePlanDetail(상세 통계·경계), MobileRouteStats(경로 통계 공용),
                              #   MobilePlanListState, MobileSubscriptionLabel,
                              #   HikingSession(점 반영·주기 이탈 판정·진행 방향), HikingDisplay(진행 카드·배너·위치 안내 문구),
                              #   HikingMapGeometry(정확도 원), LocationFixMapping(플러그인 위치 → LocationFix),
                              #   LocationPermissionMapping(플러그인 권한 상태 → LocationPermissionResult),
                              #   OffRouteThresholdStorage(이탈 기준 기기 저장), MobileBackNavigation(Android 뒤로 버튼 판단),
                              #   MobileShellNavigation(셸 탭·상세·시트 상태), HikingMapCamera(지도 시점·경로 맞춤·지도 버튼),
                              #   MapViewModeStorage(2D/3D 기기 저장), MapViewModeCamera(모드별 카메라 값·코드 이동 기울기·2D/3D 버튼)
    ui/                       # 모바일 화면 (*View.tsx + use*State.ts)
      plans/                  # 계획 탭·목록(MobilePlanListView)·상세(= 현재 위치 화면: 머리·계획 요약 카드·조립)
      hiking/                 # 상세의 부품(지도·진행 카드·고도 그래프·배너·이탈 기준 시트·하단 버튼), useHikingSessionState(세션)
      settings/               # 설정 탭과 묶음 뷰(계정·구독·데이터 출처·정책·앱 정보)
      shell/                  # 셸(탭 내용 + 하단 탭 + 토스트, 계획 상세는 전체 화면), useMobileBackButton(Android 뒤로 버튼)
    ShareFileAdapter.ts       # 계획 GPX 내보내기(파일 저장 + 공유 시트) — M3
    OfflinePackStorageAdapter.ts   # 오프라인 팩 파일(@capacitor/filesystem 앱 데이터 폴더) → OfflinePackStoragePort — 17절
    offline/                  # 오프라인 팩: OfflinePackDownloader(받기·재시도·취소·이어 받기), OfflinePackProtocol(trailpack:// 로컬 우선),
                              #   OfflinePackService(목록·계정 거르기·색인·삭제·로그아웃), OfflinePackRuntime(앱 하나뿐인 서비스·프로토콜 등록)
    state/                    # OfflinePackStore (팩 목록·보일 계정·받는 중 진행률)
  shared/
    domain/field/             # 순수 로직 (테스트 대상)
      RouteProgressCalculator.ts  # 경로 투영·진행률·남은 거리/오르막
      OffRouteDetector.ts     # 이탈 판정(거리·지속 시간·해제)
      LocationFilter.ts       # 정확도·속도 기반 점 거르기, 튄 채택 점 뒤 기준점 다시 잡기 판정
      SunsetRisk.ts           # 예상 도착 vs 일몰 판정
```

- 렌더러 공용 부분(지도 스타일·레이어·스토어·서비스·cloud)은 `src/renderer`에서 그대로 import 한다. 모바일 화면이 데스크탑 전용 UI(타이틀바, 넓은 패널)를 끌고 오지 않도록, 필요해지면 공용 부분을 `src/renderer` 안에서 화면과 분리한다.
- 서버: 새 테이블 없음(기록을 하지 않으므로 `hike_records` 계획은 취소). Supabase Auth 리디렉트 허용 목록에 딥링크 추가. Apple 공급자.
- CSP: 앱 내 출처는 `capacitor://localhost`(iOS)·`https://localhost`(Android). 웹 CSP를 바탕으로 로컬 타일 프로토콜을 더한다. 공개 API의 CORS가 이 출처를 받아 주는지 M0에서 확인(안 되면 해당 호출만 네이티브 HTTP로).

## 8. 단계

| 단계 | 내용 | 완료 조건 |
|---|---|---|
| **M0 기반** | Capacitor 셋업, 모바일 빌드, `MobileHikeApi`, 딥링크 로그인(+Apple), 계획 목록 읽기, 지도 표시 | iOS 시뮬레이터·Android 기기에서 로그인 → 계획 지도 표시. 중저가 Android에서 지도 성능·CORS 확인 |
| **M1 산행 모드(온라인)** | 현재 위치, 진행률, 남은 거리·오르막·예상 도착, 일몰 경고, 이탈 알림 | 실제 산책로에서 진행률·이탈 알림 확인 |
| **M2 오프라인** (F32 구현, 2026-12-09) | 오프라인 팩(계획·기본 지도(OpenFreeMap 경로 주변)·음영 DEM·글리프 — Plus 전용), 팩 관리. 등산로·날씨 스냅숏은 범위 밖(17절) | 비행기 모드에서 계획 열기 → 현재 위치·진행률 동작, 저장한 일반 지도가 보임 |
| **M3 GPX 내보내기** | 계획 경로 GPX 생성, 공유 시트로 내보내기 | iOS·Android에서 내보낸 파일을 다른 앱(예: 기록 앱·시계 앱)에서 열어 경로가 맞게 보임 |
| **M4 출시** | 아이콘·스플래시, 권한 설명 문구, 개인정보 라벨(위치), 개인정보처리방침 갱신, 스토어 등록 | 양 스토어 심사 통과 |
| M5 (나중) | 실제 걸은 속도 반영 예상 시간(기기 메모리 안에서만) | — |

## 9. 미결정 사항

1. ~~**오프라인 기본 지도 출처**~~ — **결정(2026-12-09)**: 자체 호스팅하지 않고 OpenFreeMap 공개 인스턴스에서 **경로 주변 타일만**(양쪽 2 km, 줌 10–14, 팩 하나 2,000장 상한) 받는다. 공용 서버 부담을 줄이려 범위·상한·동시 요청 6개로 제한한다(17절).
2. ~~**무료/Plus 구분**~~ — **결정(2026-12-09)**: 오프라인 팩은 **Plus 전용**(`PaidFeature.OFFLINE_PACK`, 베타 개방 중에는 모두). 서버 강제 없이 앱에서만 잠근다. GPX 내보내기·이탈 알림은 모바일에서 막지 않는다(13.5).
3. **위치정보법** — 기록을 하지 않고 위치는 기기 화면 안에서만 쓰며 서버로 보내지 않으므로 영향이 적다. 개인정보 라벨·처리방침에 "위치: 기기 안에서만 사용, 저장·전송 안 함"으로 적는다(M4). 나중에 위치를 서버에 보내는 기능을 넣으면 그때 다시 검토.
4. **로그인 공급자** — Apple 로그인 추가(iOS 필수 가능성 높음). 웹·데스크탑에도 노출할지.
5. **앱 정보** — 앱 이름(Trail Studio), 번들 id(예: `app.trailstudio`), 딥링크 스킴, 아이콘.
6. **스토어 계정** — Apple Developer Program(연간 유료)·Google Play Console(1회 등록비) 가입은 사용자가 직접.
7. **동서트레일 데이터** — 숲나들e 이용 조건 확인(F19)이 끝나야 앱 번들에 넣어 배포할 수 있다.

## 10. 검증 계획

- 순수 로직(`src/shared/domain/field`)은 데스크탑과 같은 방식으로 vitest 테스트(투영·진행률, 이탈 지속 시간·해제, 점 거르기, GPX 생성, 타일 목록·용량, 일몰 판정).
- 기기 확인: iOS 시뮬레이터(위치 시뮬레이션 GPX 재생)와 실제 Android 기기. 산행 시나리오는 GPX 재생으로 반복 확인하고, 단계마다 한 번은 실제로 걸어 본다.
- 배터리: 산행 화면(화면 켜짐·위치 감시)을 1시간 켜 두었을 때 소모량을 실제 기기로 측정해 기록(M4 전).

## 11. M0 상세 스펙 — 기반

목표: iOS·Android 앱이 빌드되고, 로그인 → 내 계획 목록 → 계획을 지도에 띄우기까지 된다. 산행·오프라인·GPX 기능은 없다.

### 11.1 앱 정보 (임시값 — 미결정 5가 정해지면 바꾼다)

| 항목 | 값 |
|---|---|
| 앱 이름 | `Trail Studio` |
| appId(번들 id·패키지명) | `app.trailstudio` |
| 딥링크 스킴 | `trailstudio` |
| 로그인 redirect URL | `trailstudio://auth/callback` (Supabase Redirect URLs에 추가 — `docs/ServerSetup.md`) |

### 11.2 빌드·셸

- 의존성: `@capacitor/core`, `@capacitor/app`(딥링크 수신), `@capacitor/browser`(로그인 시트), 개발용 `@capacitor/cli`·`@capacitor/ios`·`@capacitor/android`.
- `capacitor.config.ts`: appId·appName 위 값, `webDir: 'dist-mobile'`. `ios/`·`android/` 네이티브 프로젝트를 만들어 커밋한다(빌드 산출물·Pods·`.gradle` 등은 각 프로젝트 `.gitignore`로 제외).
- iOS `Info.plist`에 URL 스킴 `trailstudio`, Android `AndroidManifest.xml`의 메인 액티비티에 `trailstudio://auth` intent-filter(`VIEW`, `DEFAULT`, `BROWSABLE`).
- `vite.mobile.config.ts`: root `src/mobile`, 출력 `dist-mobile/`, base `./`, 별칭 `@shared`·`@renderer`·`@web`·`@mobile`. 웹과 같은 `assertClientSafeCloudEnv`로 비밀 키가 있으면 빌드 실패. index.html에 모바일 CSP meta를 넣는다.
- npm 스크립트: `build:mobile`(vite 빌드), `mobile:sync`(`build:mobile` 후 `cap sync`), `mobile:ios`·`mobile:android`(`cap open`). 기존 `build:web`·데스크탑 빌드는 바뀌지 않는다.
- tsconfig·eslint가 `src/mobile`도 검사한다. `src/mobile`에서도 `electron`·`node:*` import 금지(웹과 같은 규칙).

### 11.3 MobileHikeApi

`HikeApi`를 구현한다. 데이터 조회·캐시·로컬 계획 저장소는 웹 어댑터(`BrowserHttpAdapter`, IndexedDB 캐시·계획 저장소, 메모리 대체)를 그대로 쓴다.

| 메서드 | 모바일 동작 |
|---|---|
| 데이터 조회 | 웹과 같은 공용 게이트웨이. 국내 등산로 타일 주소는 페이지 주소가 아니라 `VITE_PUBLIC_SITE_URL`로 만든다(데스크탑과 같은 `buildTrailTileBaseUrl`). Overpass 미러는 웹 목록. |
| `getOAuthRedirectUrl` | `trailstudio://auth/callback` |
| `beginOAuth` | 아래 11.4 |
| `exportGpx`·`importGpx` | M0에서는 지원하지 않음 — "모바일 앱에서는 아직 지원하지 않습니다." 로 reject (M3에서 공유 시트로) |
| `openExternal` | 데스크탑·웹과 같은 URL 검증 후 `Browser.open` |
| `getPrivacyPolicyUrl`·`getTermsUrl` | `VITE_PUBLIC_SITE_URL` 기준(데스크탑과 같은 함수) |
| `getBillingCheckout` | 읽기 전용, 외부 구독 주소 없음(`isReady` false) — 앱 안 결제·외부 결제 안내 없음 |
| `requestBillingAuth` | 데스크탑과 같이 거부 |

### 11.4 딥링크 로그인

- `beginOAuth(authorizeUrl)`: 기존 `validateAuthorizeUrl`로 검증 → 앱 URL 수신 리스너 등록 → `Browser.open`(iOS SFSafariViewController, Android Custom Tabs).
- 수신한 URL이 `trailstudio://auth/callback`으로 시작하고(쿼리 앞까지 정확히 일치) 8192자 이하면 로그인 시트를 닫고 그 URL로 resolve. 그 밖의 URL은 무시한다.
- 사용자가 시트를 닫으면(`browserFinished`) 800 ms(`BROWSER_FINISHED_GRACE_MS`) 더 기다린 뒤 null로 resolve(취소) — Android는 시트가 먼저 닫히고 콜백이 뒤따라 오기도 하므로 그 사이 온 콜백이 이긴다. 5분 안에 콜백이 없으면 시트를 닫고 null(데스크탑 3분보다 긴 것은 휴대폰에서 계정 선택·2단계 인증이 끼는 일이 많아서).
- 시트 닫기·시간 초과(null)는 `AuthService`에서 안내 문구 없이 취소로 끝난다(데스크탑 루프백의 시간 초과는 기존 안내 유지).
- 새 `beginOAuth`는 이전 대기를 null로 끝낸다. 끝나면 리스너를 모두 해제한다. 한 대기가 두 번 resolve되지 않는다.
- `AuthService`: redirect URL이 데스크탑 루프백 **또는 모바일 딥링크**이면 "앱으로 돌아오는 로그인"으로 본다 — 흐름 id를 sessionStorage에 남기지 않고, 진행 안내는 "브라우저에서 로그인을 마치면 자동으로 돌아옵니다."
- M0의 알려진 제한:
  - 콜드 스타트 딥링크(로그인 중 앱이 종료된 뒤 콜백으로 다시 열림)는 처리하지 않는다 — 다시 로그인한다.
  - ~~Android 하드웨어 뒤로 버튼은 아직 처리하지 않는다(M1).~~ → M1에서 처리: 산행 화면은 열린 창을 닫거나 "산행 종료" 확인을 띄우고(앱을 끝내지 않음), 계획 상세 → 목록, 설정 탭 → 계획 탭, 계획 목록 → 앱 종료(`App.exitApp`). (14.2에서 종료 확인은 없앰)
  - `VITE_AUTH_PROVIDERS`에 `apple`을 넣으면 데스크탑·웹 로그인 창에도 Apple 버튼이 보인다.
- 공급자: `AuthProvider`에 `apple` 추가(`VITE_AUTH_PROVIDERS` 허용값, 라벨 "Apple"). 실제 사용은 Supabase Apple 공급자 설정 후.

### 11.5 모바일 화면

- 앱 게이트는 데스크탑·웹과 같다(설정 안내 → 확인 중 → 본 화면, 로그인은 필요할 때 로그인 창 — `docs/Spec.md` F12-A). 로그인 창(`LoginDialogView`)·설정 안내·대기 화면 컴포넌트를 재사용하고, 본 화면만 모바일 셸(`MobileShellView`)로 바꾼다. 셸 key는 `nextShellKey`로 정한다 — 로그아웃·계정 전환이면 새로 마운트하고, 비로그인 → 로그인은 유지한다.
- 하단 탭(M0): **계획**, **설정**. 탐색 탭은 해당 단계에서 추가한다(기록 탭은 만들지 않는다 — 1절).
- **계획 탭**: 마운트 시 기존 `refreshPlans()`로 계정 계획을 불러온다. 목록 행: 계획 이름, 산 이름, 거리·오르막(기존 `RouteStats` 계산), 수정일. 불러오는 중·빈 목록·실패(다시 시도 버튼) 상태. 행을 누르면 계획 상세. 앱이 다시 앞으로 오거나(visibilitychange) 계획 탭을 누르면 다시 불러온다 — 마지막으로 불러온 뒤 30초가 지났을 때만.
- (14절에서 대체) **계획 상세**: 뒤로 버튼, 이름, 통계(거리·오르막·내리막·예상 시간 — 기존 계산 재사용, 출발 일시 기준), 지도(MapLibre, 2D, 위성+지명 기본 지도는 기존 `createBaseStyle` 재사용, 경로 선은 기존 경로 스타일 값)로 경로 전체가 보이게 맞춘다. 지도는 상세 화면에서만 만들고 나가면 제거한다. → 14.1: 전체 화면 현재 위치 화면(통계 격자·미리보기 지도 없음, 계획 요약 카드).
- **설정 탭**: 계정(표시 이름·이메일, 로그아웃 — 기존 로그아웃 흐름), 구독 상태(읽기 전용: "Trail Studio Plus 이용 중"/"무료" — 결제·외부 결제 링크 없음), 데이터 출처(F16 목록 재사용), 개인정보처리방침·이용약관 링크, 앱 버전.
- 토스트: 공용 서비스가 띄우는 토스트(`ToastStackView`, `Toast.css` 공용)를 셸에 그린다 — 하단 탭 위, 안전 영역 안.
- 레이아웃: 세로 화면 기준, 안전 영역(`env(safe-area-inset-*)`) 반영, 터치 대상 최소 44pt, 다크 테마 토큰 재사용. 데스크탑 타이틀바·패널 CSS를 불러오지 않는다.

### 11.6 M0 테스트

- 딥링크 로그인 어댑터: 정상 콜백 resolve·시트 닫기, 다른 URL 무시, 접두사만 비슷한 URL(`trailstudio://auth/callbackx`, `trailstudio://evil/auth/callback`) 무시, 8192자 초과 무시, 시트 닫힘 → 유예 800 ms 뒤 null, 시트 닫힘 직후 온 콜백은 resolve, 5분 → null, 새 시도가 이전 시도를 null로 끝냄, 리스너 해제, 잘못된 인가 URL 거부(브라우저를 열지 않음).
- `AuthService`: 모바일 redirect면 흐름 id 저장 안 함·`isAwaitingBrowser` true, beginOAuth null이면 안내 없는 취소(데스크탑은 시간 초과 안내).
- `MobileHikeApi`: 리디렉트 URL, GPX 미지원 메시지, 결제 읽기 전용, 등산로 타일·개인정보처리방침 주소가 `VITE_PUBLIC_SITE_URL`에서 만들어짐.
- `AuthProvider` apple 파싱.
- 모바일 CSP: 웹 CSP에서 포트원 결제(script-src·frame-src·connect-src)를 뺀 허용 대상 + Supabase origin + 공개 웹 origin(등산로 타일). 웹 CSP 문자열은 바뀌지 않는다.
- 계획 목록 행 요약 문구(거리·오르막·수정일 형식) 순수 함수.

### 11.7 M0 확인

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:web`, `npm run build:mobile`, `npx cap sync` 통과.
- iOS 시뮬레이터에서 앱 실행 → 비로그인 계획 탭 → "로그인"으로 로그인 창 → (Supabase에 redirect URL 등록 후) 로그인 → 계획 목록 → 상세 지도. 등록 전이면 로그인 창까지 확인.
- Android는 `cap sync` 후 Gradle 빌드(`assembleDebug`) 통과까지. 실제 기기 확인은 사용자 기기로.

## 12. M1 상세 스펙 — 산행 모드(온라인·화면 켜짐)

목표: (14절부터는 "산행 시작" 없이 계획 상세를 열면 바로) 내 위치가 계획 경로의 어디쯤인지와 남은 거리·오르막·예상 도착을 보여 주고, 경로를 벗어나거나 일몰 전에 못 내려올 것 같으면 알려 준다. 화면이 켜져 있는 동안만 동작한다(백그라운드 위치·기록은 하지 않음 — 1절, 오프라인은 M2). 음성 안내·갈림길 안내·경로 재탐색은 하지 않는다(2026-12-07 결정).

### 12.1 플러그인·권한

- `@capacitor/geolocation`(앞화면 위치 감시), `@capacitor/haptics`(진동), `@capacitor-community/keep-awake`(산행 모드 동안 화면 꺼짐 방지). Capacitor 8과 맞는 버전.
- iOS `Info.plist`: `NSLocationWhenInUseUsageDescription` = "산행 중 내 위치를 계획 경로 위에 표시하고, 경로를 벗어나면 알려 드리기 위해 위치를 사용합니다." (항상 허용은 M3에서)
- Android: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`(백그라운드 위치 권한은 M3).
- 권한은 계획 상세를 처음 열 때 요청한다(14.1). 결과(`LocationPermissionResult`)에 따라 상세 화면에 안내와 다시 시도 버튼을 보여 주고, 지도·경로는 그대로 보인다.
  - `GRANTED`(정확한 위치 허용): 연속 감시를 시작한다.
  - `DENIED`: "위치 권한이 없어 현재 위치를 표시할 수 없습니다. 설정에서 위치 접근을 허용해 주세요."
  - `APPROXIMATE_ONLY`(Android에서 대략적 위치만 허용 — `location`은 허용이 아니고 `coarseLocation`만 허용): "정확한 위치를 허용해야 경로 진행을 계산할 수 있습니다. 설정에서 정확한 위치를 켜 주세요." 대략적 위치로는 진행률·이탈을 판정하지 않는다.
  - `UNAVAILABLE`(기기의 위치 서비스가 꺼져 권한 요청 자체가 실패): 감시 실패(`FAILED`)와 같이 "위치를 가져오지 못했습니다. 기기의 위치 서비스가 켜져 있는지 확인한 뒤 다시 시도해 주세요."
- 위치 감시: 높은 정확도(`enableHighAccuracy`), 캐시 위치 쓰지 않음(`maximumAge: 0`), 최대 대기 없이(`timeout` 없음) 연속 감시(watchPosition). Android 갱신 간격 `interval` 2초, `minimumUpdateInterval` 1초(걷는 속도에 충분하고 배터리를 덜 쓴다). 상세를 나가면(목록·다른 탭) 감시·화면 켜짐 유지를 모두 끈다.
- 어댑터는 권한 결과·감시 오류를 종류(`LocationPermissionResult`, `LocationWatchErrorKind`)로만 넘기고, 화면 문구는 `HikingDisplay`가 정한다.

### 12.2 위치 거르기 (`LocationFilter`, 순수 함수)

- 수평 정확도(accuracy)가 50 m를 넘는 점은 진행률·이탈 판정에 쓰지 않는다(화면의 내 위치 점은 정확도 원과 함께 표시).
- 직전 채택 점 대비 속도가 초속 10 m(36 km/h)를 넘으면 튀는 점으로 보고 버린다. 시각이 같거나 뒤로 간 점도 버린다.
- 첫 점은 정확도만 보고 채택한다.
- 기준점 다시 잡기: 채택 점이 튄 점이면 뒤따르는 정상 점이 모두 속도로 버려진다. 정확도는 통과했지만 버려진 점을 연속으로 모아 두고(정확도에서 버려진 점은 넣지도 끊지도 않는다), 이웃한 두 점마다 시각이 늘고, 간격이 **30초 이하**(`ANCHOR_RESET_MAX_GAP_MS = 30_000`)이고, 속도가 초속 10 m 이하인 점이 **연속 3개**(`ANCHOR_RESET_CONSECUTIVE_FIXES = 3`) 모이면 마지막 점을 새 채택 점으로 삼고 후보를 비운다. 후보끼리 맞지 않으면(시각 역행·간격 30초 초과·속도 초과) 그 점부터 다시 센다. 정상 채택이 일어나도 후보를 비운다. 다시 잡은 점의 진행률도 직전 진행 거리를 넘겨 계산한다(12.3의 −200 m ~ +1,000 m 우선 범위 — 왕복 경로에서 반대편 구간으로 건너뛰지 않게). 정말 멀리 튄 경우는 "범위 밖 최단 거리가 30 m 이상 가까우면 범위 밖" 규칙이 처리한다.

### 12.3 경로 진행률 (`RouteProgressCalculator`, 순수 함수)

- 입력: 계획 경로(고도 포함 `path`), 채택한 위치, 직전 진행 거리(m, 처음은 null).
- 경로를 누적 거리로 나눠 두고, 위치를 각 구간에 투영(`projectOntoSegment`)해 가장 가까운 구간을 찾는다. 직전 진행 거리가 있으면 **직전 진행 거리 −200 m ~ +1,000 m 범위의 구간을 우선**하고, 그 안의 최단 거리가 범위 밖 최단 거리보다 30 m 이상 멀 때만 범위 밖 구간을 택한다(왕복·겹치는 길에서 뒤로 건너뛰지 않게).
- 출력: 경로상 진행 거리(m), 경로까지 거리(m), 진행률(0–1), 남은 거리, 남은 누적 상승·하강(진행 지점 이후 프로파일로 계산), 남은 예상 시간(기존 `estimateDuration`에 진행 지점 이후 프로파일), 도착 예상 시각(현재 시각 + 남은 시간).
- 경로가 2점 미만이면 진행률을 계산하지 않는다(null).

### 12.4 경로 이탈 (`OffRouteDetector`, 순수 상태 기계)

- 상태: 경로 위 / 이탈 의심 / 이탈.
- 경로까지 거리가 기준(기본 50 m) 이상인 채택 점이 처음 오면 의심 시작 시각을 기록하고, 30초 이상 계속 기준 이상이면 **이탈**로 바꾼다(이 전환에서만 알림 1회).
- 이탈 상태에서 경로까지 거리가 기준의 0.6배(기본 30 m) 이하로 돌아오면 경로 위로 해제한다(경계에서 깜빡이지 않게 히스테리시스).
- 주기 판정: 새 점이 오지 않아도 5초마다 도착 예상 시각을 `지금 + 남은 예상 시간`으로 다시 계산하고(일몰 판정이 멈춘 시각에 묶이지 않게), 마지막 채택 점의 경로까지 거리로 이탈 지속 시간을 센다.
- 오래된 점: 마지막 채택 점을 **받은 지**(GPS 측정 시각이 아니라 점을 받은 기기 시각 `acceptedAtMs` 기준 — 두 시계는 어긋날 수 있다) **60초**(`STALE_FIX_MS = 60_000`)가 넘으면 주기 판정은 이탈 시간 세기만 건너뛴다(이탈로 넘어가지 않음 — 신호가 끊긴 동안 옛 위치로 이탈을 선언하지 않는다). 도착 예상 재계산은 계속한다. 이때 화면에 "위치 신호가 약합니다 · 마지막 위치 N분 전" 안내를 보인다(N은 같은 기기 시각 기준 경과 분, 내림, 최소 1).
- 이탈 의심 중에 신호가 끊겼다가 돌아오면, 끊긴 동안의 시간도 의심 시작 시각부터의 30초에 들어간다(의심 시작 시각을 다시 잡지 않는다 — 돌아온 첫 점이 여전히 기준 밖이면 바로 이탈일 수 있다).
- 기준은 30·50·100 m 중 고를 수 있다(산행 화면의 설정 시트, 기기에 저장 — 계정 설정과 별개).
- 알림: 진동(Haptics `notification` 경고) 1회 + 화면 위쪽 빨간 배너 "경로에서 벗어났습니다 · 경로까지 N m". 배너는 해제될 때까지 유지. 로컬 알림은 앱이 앞에 있는 M1에서는 쓰지 않는다(M3에서 백그라운드와 함께).

### 12.5 일몰 위험 (`SunsetRisk`, 순수 함수)

- 기존 `DaylightPlanner`(suncalc)로 현재 위치·날짜의 일몰 시각을 구해, 도착 예상 시각이 **일몰 30분 전 이후**이면 경고("일몰 전에 내려오기 어려울 수 있습니다 · 일몰 HH:mm"), 일몰 이후면 위험 등급으로 더 강하게 표시. 이미 일몰이 지났으면 "일몰이 지났습니다 · 헤드랜턴을 준비하세요".
- 진행률이 없으면(위치 없음) 계획 출발 시각 기준 계산을 보여 주지 않고 판정하지 않는다.

### 12.6 산행 화면

- (14절에서 대체) 계획 상세에 "산행 시작" 버튼. 누르면 전체 화면 산행 화면(탭 바 숨김)으로 바뀐다. 상세의 지도와 별도로 산행 화면이 자기 지도를 만든다(상세 지도는 내려감).
- 지도: 2D, 계획 경로 선, 내 위치 점(진행 방향 표시 — heading이 있으면 사용, 없으면 최근 두 채택 점의 방위), 정확도 원. "따라가기" 켜면 내 위치를 중심에 두고, 지도를 손으로 움직이면 따라가기가 꺼지고 "내 위치" 버튼이 나타난다. 북쪽 고정/진행 방향 회전 전환 버튼.
- 진행 카드: 진행률(%)과 막대, 남은 거리, 남은 오르막, 도착 예상 시각, 일몰까지 남은 시간(또는 일몰 경고). 위치를 아직 못 받았으면 "위치를 찾는 중…".
- 화면 배치(아래에서 위로): 하단 버튼 → 고도 그래프(12.9) → 진행 카드 → 위치 안내 → 이탈 배너(12.4)·일몰 경고(12.5). 정보는 모두 화면 하단에 한 덩어리로 쌓고, 지도는 위쪽을 넓게 쓴다. 지도 버튼(내 위치·북쪽 고정)은 이 덩어리 바로 위 오른쪽, 지도 출처 표기는 지도 오른쪽 위(접힌 형태)에 둔다. 지도의 따라가기 중심은 가리지 않는 위쪽 영역의 가운데로 맞춘다(지도 padding). 배너는 종류(`HikingBannerKind`)로 구분하고, 화면 낭독기에는 `role="status"`·`aria-live="polite"`로 알린다(거리 문구가 바뀔 때마다 끼어들지 않게).
- (14절에서 대체) 하단: "산행 종료" 버튼(확인 후 상세로 돌아감), 이탈 기준 설정 버튼. 터치 대상 48pt 이상. → 14.1: 이탈 기준·GPX 내보내기, 종료 버튼·확인 창 없음.
- 화면 꺼짐 방지를 켠다. (14절에서 대체) Android 하드웨어 뒤로 버튼은 산행 화면에서 "산행 종료" 확인을 띄우고, 상세 화면에서는 목록으로 돌아간다. → 14.2: 시트 닫기 → 목록, 종료 확인 없음.
- 상태는 화면 메모리에만 둔다(앱을 다시 시작하면 산행 모드도 끝남 — 기록·복구는 하지 않는다).

### 12.7 M1 테스트

- `LocationFilter`: 정확도 초과 버림, 비현실적 속도 버림, 시각 역행 버림, 첫 점 채택, 서로 맞는 연속 3점으로 기준점 다시 잡기.
- `RouteProgressCalculator`: 직선·꺾인 경로의 진행 거리·남은 거리·남은 오르막, 경로 밖 위치의 경로까지 거리, 왕복 경로에서 직전 진행 근처를 우선, 크게 떨어진 경우 범위 밖 선택, 경로 2점 미만 null, 끝을 지나면 진행률 1.
- `OffRouteDetector`: 30초 미만 이탈은 의심만, 30초 이상 이탈 전환 1회, 히스테리시스 해제, 기준 변경.
- `SunsetRisk`: 여유 충분·30분 미만·일몰 후 도착·이미 일몰 지남.
- 화면 상태 순수 매핑(진행 카드 문구·배너 문구·위치 안내)과 이탈 기준 저장값 파싱.
- 산행 세션: 기준점 다시 잡기(후보 간격 30초 초과 시 다시 세기, 왕복 경로의 돌아오는 구간 유지), 주기 판정의 도착 예상 재계산·60초 넘은 점에서 이탈 시간 세기 건너뜀(기기 수신 시각 기준). 권한 상태 매핑, 플러그인 위치 매핑(heading -1·범위 밖·숫자 아님), 정확도 원, Android 뒤로 버튼 판단의 모든 분기.

### 12.8 M1 확인

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:mobile`, `npx cap sync`, iOS 시뮬레이터 빌드, Android `assembleDebug`.
- iOS 시뮬레이터에서 위치를 계획 경로 위 지점으로 지정 → 진행 카드 값, 경로 밖 지점으로 바꿔 30초 후 이탈 배너, 다시 경로로 오면 해제. 권한 거부 시 안내.
- 실제 걷기 확인은 사용자 기기로.

### 12.9 고도 표시 (M1 추가)

산행 중 현재 고도와 경로 고도 그래프를 보여 준다.

- **현재 고도 값**: 계획 경로의 지형 고도(경로 꼭짓점 `elevation`)를 진행 지점에서 선형 보간한 값을 쓴다(`RouteProgress.elevation`, `RouteProgressCalculator`가 계산). GPS 고도는 흔들림이 커서 쓰지 않는다.
  - 경로 이탈(`OFF_ROUTE`) 중에는 경로 고도가 내 위치의 고도가 아니므로, 채택 점의 GPS 고도(`LocationFix.altitude`)를 대신 쓰고 값 옆에 "GPS"라고 표시한다. GPS 고도도 없으면 "—".
  - 진행률이 없으면(위치 전) 표시하지 않는다.
- **진행 카드**: 기존 4칸(남은 거리·남은 오르막·도착 예상·일몰)에 "현재 고도 N m" 칸을 더한다. 형식은 기존 `formatElevation`과 같다(정수 m, 천 단위 쉼표).
- **고도 그래프** (`MobileHikingElevationView`, 진행 카드 아래·하단 버튼 위)
  - 계획 경로 전체의 거리–고도 프로파일을 손으로 그린 SVG 영역 그래프로 그린다(외부 차트 라이브러리 없음). 높이 약 72pt, 화면 폭에 맞춘다.
  - 지나온 구간(출발 ~ 진행 거리)은 진한 색, 남은 구간은 연한 색으로 구분한다.
  - 현재 진행 거리 위치에 세로선과 점(경로 고도)을 표시한다. 경로 이탈 중에도 마지막 진행 지점에 표시한다.
  - 축 눈금은 최소·최고 고도 두 값만 왼쪽에 작게 적는다. 터치 상호작용은 없다.
  - 그래프 표시 여부를 진행 카드에서 접고 펼칠 수 있다("고도 그래프" 토글, 기본 펼침, 화면 메모리에만 저장).
  - 경로가 진행률 계산 불가(2점 미만)이면 그래프를 숨긴다.
- **순수 함수** (`src/mobile/util/HikingElevationChart.ts`): 경로 프로파일(누적 거리·고도)과 진행 거리, 폭·높이를 받아 SVG 경로 문자열(지나온 영역·남은 영역), 현재 위치 x·y, 최소·최고 고도를 돌려준다. 고도 범위가 0이면(평지) 가운데 선으로 그린다. 꼭짓점이 많으면 폭 픽셀 수 정도로 간추린다.
- **테스트**: `RouteProgress.elevation` 보간(구간 중간·양 끝), 이탈 중 GPS 고도 대체·"GPS" 표시·없으면 "—", 그래프 함수(지나온/남은 영역 분할 지점, 평지, 진행 0과 끝, 간추리기).

## 13. M3 상세 스펙 — 계획 GPX 내보내기

목표: 계획 상세에서 "GPX 내보내기"를 누르면 계획 경로를 GPX 파일로 만들어 OS 공유 시트로 넘긴다. 파일은 기기 안에서만 만들고 서버로 보내지 않는다. 오프라인에서도 된다.

### 13.1 플러그인
- `@capacitor/filesystem`(캐시 폴더에 파일 쓰기), `@capacitor/share`(공유 시트). 둘 다 Capacitor 8 버전. 추가 권한·Info.plist 항목은 없다(캐시 폴더만 쓴다).

### 13.2 파일 만들기 (공용 코드 재사용)
- 내용은 데스크탑·웹과 같은 `serializeGpx(plan)`(GPX 1.1, `<trk>`의 점마다 위도·경도·고도, 경유점은 `<wpt>`). 계획 경유점에는 이름이 없으므로 `<wpt>`에도 이름을 넣지 않는다(공용 코드를 바꾸지 않는다).
- 파일 이름은 `buildGpxFileName(plan.name)`(`<계획 이름>.gpx`, 쓸 수 없는 문자는 `_`).
- 내보내기 전에 `validateRoutePlan(plan)`으로 검증한다(웹과 같음).

### 13.3 공유 (`ShareFilePort` / `ShareFileAdapter`)
- 포트 `src/mobile/port/ShareFilePort.ts`: `shareTextFile({ fileName, content, dialogTitle }) → Promise<ShareFileResult>` (플러그인이 MIME을 받지 않아 확장자로 판단한다).
- 결과 enum `src/mobile/model/ShareFileResult.ts`: `SHARED`, `CANCELLED`.
- 어댑터 `src/mobile/ShareFileAdapter.ts`: `Filesystem.writeFile`(Cache 폴더, `gpx-export/<파일 이름>`, UTF-8, recursive)로 쓰고 돌려받은 uri로 `Share.share({ files: [uri], dialogTitle })`를 연다. 쓰기 전에 이전 내보내기 폴더를 지워 파일이 쌓이지 않게 한다.
- 사용자가 공유 시트를 닫으면 플러그인이 "Share canceled" 오류로 reject 한다 → `CANCELLED`. 판정은 순수 함수 `isShareCancelledError`(`src/mobile/util/ShareCancel.ts`)로 한다. 그 밖의 오류는 그대로 던진다.

### 13.4 HikeApi 연결
- `MobileHikeApiParts.createMobileGpxApi(sharePort)`가 `exportGpx`·`importGpx`를 만든다.
  - `exportGpx(plan)`: 검증 → GPX 생성 → 공유. `SHARED`면 파일 이름, `CANCELLED`면 `null`을 돌려준다(데스크탑 저장 대화상자 취소와 같은 의미).
  - `importGpx`: 계속 지원하지 않는다 — "모바일 앱에서는 GPX 가져오기를 지원하지 않습니다."로 reject.
- 기존 `createMobileUnsupportedGpxApi`는 없앤다.

### 13.5 화면
- 계획 상세 하단 버튼 줄에 "이탈 기준" 옆으로 "GPX 내보내기"를 둔다(14.1).
- 누르는 동안(공유 시트가 열려 있는 동안) 버튼을 비활성화하고 "내보내는 중…"으로 바꾼다. 두 번 눌러도 한 번만 실행한다.
- 결과 알림(기존 토스트): 공유 완료 → "GPX를 내보냈습니다." / 취소 → 알림 없음 / 실패 → 오류 메시지(없으면 "GPX를 내보내지 못했습니다.").
- 무료/Plus: 미결정 2의 권장대로 모바일에서는 막지 않는다(데스크탑은 Plus 전용 그대로).

### 13.6 M3 테스트
- `exportGpx`: 공유 포트에 `serializeGpx` 결과·파일 이름이 넘어가는지, `SHARED` → 파일 이름, `CANCELLED` → null, 포트 오류는 그대로 reject, 잘못된 계획은 공유 전에 reject.
- `importGpx`: 한글 안내로 reject.
- `isShareCancelledError`: "Share canceled"(대소문자·cancelled 철자 포함) → true, 다른 오류·문자열 아닌 값 → false.
- 계획 상세 내보내기 상태(순수 로직으로 분리): 완료·취소·실패 메시지, 진행 중 중복 실행 막기.

### 13.7 M3 확인
- iOS 시뮬레이터에서 공유 시트가 뜨고 "파일에 저장"으로 저장된 파일 내용이 맞는지.
- 실기기(iPhone)에서 다른 앱(파일·기록 앱)으로 넘겨 경로가 보이는지. Android는 기기 확인 때.

## 14. 계획 상세 = 현재 위치 화면 ("산행 시작" 없앰, 2026-12-07 결정)

기록을 하지 않기로 했으므로(1절) 산행을 "시작·종료"할 이유가 없다. 계획 상세를 열면 곧바로 지금 그 계획 경로 어디쯤인지 보여 준다. 12.6의 산행 화면이 계획 상세를 대신한다.

### 14.1 화면
- 계획 목록에서 계획을 누르면 전체 화면 상세(탭 바 숨김)가 열린다. 지도·하단 정보 덩어리·지도 버튼·출처 표기 배치는 12.6과 같다.
- 맨 위 왼쪽에 "‹ 목록" 버튼과 계획 이름(한 줄, 넘치면 말줄임)을 지도 위에 띄운다(반투명 배경, 안전 영역 아래).
- 하단 정보 덩어리(위에서 아래로): 배너(12.4·12.5) → 위치 안내 → 진행 카드 또는 계획 요약 → 고도 그래프(12.9) → 하단 버튼.
  - 위치를 아직 못 받았거나 권한이 없으면 진행 카드 대신 **계획 요약**(거리·예상 시간·누적 상승·누적 하강·출발·도착 예상, 기존 `summarizePlanDetail` 문구)을 보여 준다. 위치를 받으면 진행 카드(12.6)로 바뀐다.
  - 고도 그래프는 위치가 없어도 경로 프로파일을 보여 주고(진행 표시 없음), 위치를 받으면 진행 위치를 표시한다.
- 지도 시점: 위치를 받기 전(기다리는 중·권한 거부)에는 경로 전체를 가리지 않는 영역에 맞춘다(위 여백 = 상태 막대 + 머리, 아래 = 정보 덩어리 높이 + 여백, 양옆 약 24pt). 위치 없이 덩어리 높이가 바뀌면 다시 맞추고, 위치를 받으면 따라가기(12.6)로 넘어간다. 사용자가 지도를 움직였으면 다시 맞추지 않는다. 판단은 순수 함수(`HikingMapCamera`). "북쪽 고정/진행 방향" 버튼은 위치를 받은 뒤에만 보인다(위치 전에는 효과가 없다).
- 하단 버튼: "이탈 기준 N m"(시트), "GPX 내보내기"(13절). "산행 종료" 버튼과 종료 확인 창은 없앤다.
- 위치 감시·화면 꺼짐 방지는 상세가 열려 있는 동안만 켠다. 목록으로 돌아가거나 다른 탭으로 가면 끈다(포그라운드만 — 5.1).
- 위치 권한은 상세를 처음 열 때 요청한다. 거부해도 계획 요약·지도·고도 그래프·GPX 내보내기는 그대로 쓴다(위치 안내 + 다시 요청 버튼).
- 목록을 다시 읽어 계획이 바뀌면(id 또는 수정일) 상세를 새 계획으로 다시 그린다(진행 상태도 새로 시작). 계획이 목록에서 사라지면 목록으로 돌아간다(기존과 같음).

### 14.2 뒤로 버튼 (Android)
- 로그인 창(F12-A)이 열려 있으면 먼저 로그인 창을 닫는다(로그인 진행 중이면 그 시도를 취소). 아니면 시트가 열려 있으면 시트를 닫는다. 아니면 상세 → 목록. 설정 → 계획 탭, 목록 → 앱 종료(기존과 같음). 종료 확인은 없다.

### 14.3 정리
- 없애는 것: "산행 시작" 버튼, 셸의 산행 상태(`hikingPlan`), "산행 종료" 버튼·확인 창(`MobileHikingEndConfirmView`), `HikingOverlay.END_CONFIRM`, `MobileBackAction.CONFIRM_END_HIKE`, 예전 상세 지도(`MobilePlanMapView`)와 통계 격자. 쓰이지 않게 된 CSS도 지운다.
- 순수 로직(`LocationFilter`·`RouteProgressCalculator`·`OffRouteDetector`·`SunsetRisk`·`HikingSession`)은 그대로 쓴다.

### 14.4 테스트
- 뒤로 버튼 판단: 로그인 창 열림 → 로그인 창 닫기(다른 상태보다 먼저), 시트 열림 → 시트 닫기, 상세 → 목록, 종료 확인 동작이 없어졌는지.
- 셸 상태: 상세 열기·닫기, 탭 전환 시 상세 닫힘(기존 테스트 갱신).
- 하단 카드 선택(순수 함수): 진행률 있음 → 진행 카드, 없음 → 계획 요약.

### 14.2 하단 시트 (2026-12-11)

하단 정보 덩어리가 지도를 너무 많이 가려, 지도 앱처럼 화면 아래에 붙은 시트로 바꾼다.

- **접힌 상태(기본)**: 손잡이, 핵심 수치 한 줄, 버튼 줄. 진행 중이면 진행률·얇은 막대와 남은 거리·도착 예상·일몰까지, 위치 전이면 상태 문구와 거리·예상 시간·누적 상승.
- **펼친 상태**: 손잡이, 버튼 줄, 기존 진행 카드(또는 계획 요약)와 고도 그래프. 높이는 화면의 70%까지, 넘치면 펼친 정보만 스크롤한다.
- 시트 머리(손잡이·핵심 한 줄)를 누르면 바뀌고, 24px 넘게 위로 끌면 펼치고 아래로 끌면 접는다(`resolveSheetGesture`). 손잡이는 버튼이라 키보드·화면 낭독기로도 바꾼다.
- 버튼 줄: 오프라인 저장·이탈 기준·GPX·제보를 한 줄에 두고(높이 48pt), 좁으면 옆으로 민다.
- 위치 안내(권한 다시 요청)는 시트 안 머리 아래, 이탈·일몰 배너는 시트가 아닌 화면 위 머리 아래에 띄운다.
- 지도 버튼은 시트 바로 위 오른쪽, 지도 여백·따라가기 중심은 시트 높이를 따른다(12.6과 같은 방식).

## 15. 3D 지형 보기 (2026-12-08)

계획 상세(현재 위치 화면) 지도를 데스크탑처럼 3D 지형으로 볼 수 있게 한다. 성능·배터리 때문에 기본은 2D이고(2절 위험 표), 사용자가 켤 때만 지형을 불러온다.

### 15.1 화면
- 지도 버튼 묶음(정보 덩어리 바로 위 오른쪽) 맨 위에 "2D/3D" 전환 버튼을 둔다. 위치가 없어도 항상 보인다. 현재 상태를 글자로 보여 주고(`2D`/`3D`), 3D일 때 강조한다. 터치 대상 48pt 이상, `aria-pressed`.
- 선택은 기기에 저장한다(`localStorage`, 키 `ridgeline.mobile.map-3d.v1`, 값 `1`/`0`, 이탈 기준과 같은 방식). 저장값이 없거나 읽을 수 없으면 2D.

### 15.2 3D 모드
- 데스크탑과 같은 DEM(Terrarium 타일, `MapSourceId.DEM_TERRAIN`)으로 `setTerrain`, 과장 1.3(데스크탑 기본값과 같음). 2D로 돌아가면 `setTerrain(null)`로 지형을 끈다(지형 타일을 더 받지 않게).
- 기울기 60°. 전환할 때 600ms로 부드럽게 기울이거나 편다. 3D에서 손으로 기울일 수 있는 최대는 70°(데스크탑 85°보다 낮춰 지평선 쪽 타일을 덜 받는다).
- 2D로 바꿀 때는 제스처를 바로 막고, 기울기를 다 편 뒤(`moveend`) `maxPitch` 0으로 고정하고 지형을 끈다(먼저 `maxPitch` 0을 걸면 한 번에 펴져 튄다). 펴는 중에 다른 움직임에 끊겨 기울기가 남으면 다시 편다.
- 스타일을 불러오기 전에 3D로 시작하거나 바꾸면 기울기·제스처만 먼저 바꾸고, 지형은 `load` 때 켠다.
- 3D에서는 두 손가락 기울이기·회전을 허용한다. 2D에서는 지금처럼 막고 pitch 0으로 고정한다(`maxPitch` 포함).
- 사용자가 두 손가락으로 기울이거나 회전하면 끌기·확대와 같이 따라가기·경로 다시 맞추기를 멈춘다(`pitchstart`/`rotatestart`, `originalEvent`가 있을 때).
- 시점 규칙(14.1)은 그대로 쓰되 지금 기울기를 유지한다: 경로 맞춤(`fitBounds`)·따라가기(`easeTo`)·첫 따라가기 줌·진행 방향 회전 모두 현재 모드의 pitch를 넘긴다. 위치가 없을 때 3D로 바꾸면 기울인 상태로 경로를 다시 맞춘다.
  - 예외: 사용자가 움직인 뒤(따라가기 꺼짐) 3D에서는 진행 방향 회전이 pitch를 넘기지 않는다 — 사용자가 손으로 바꾼 기울기를 되돌리지 않는다. "내 위치"로 따라가기를 다시 켜면 60°로 돌아간다. 2D에서는 언제나 0.
  - 예외: 사용자가 움직인 뒤(따라가기 꺼짐) 3D 북쪽 고정에서는 위치가 바뀌어도 bearing을 넘기지 않는다(`resolveCameraBearing`이 null) — 사용자가 두 손가락으로 돌린 방위를 북쪽으로 되돌리지 않는다. 진행 방향 회전이면 그대로 진행 방향으로 돌리고, 2D 북쪽 고정은 언제나 0. "내 위치"로 따라가기를 다시 켜면 북쪽으로 돌아간다.
  - 3D → 2D로 바꿀 때 북쪽 고정이면 펴는 움직임에 bearing 0을 함께 넣는다(진행 방향 회전이면 방위를 그대로 둔다).
  - 지형을 켜거나 끈 뒤 경로 맞춤 시점이면 경로를 다시 맞춘다: 3D는 지형을 켠 뒤 기울이며 맞추고(불러오기 전에 3D면 `load`에서 지형을 켠 뒤), 2D는 다 펴고 지형을 끈 뒤 한 번 맞춘다.
  - 펴기가 끝난 `moveend` 안에서 바로 `easeTo`를 부르지 않는다 — 다음 처리를 `requestAnimationFrame`으로 한 프레임 미루고, 다시 3D로 바꾸거나 지도를 지우면 그 프레임도 취소한다.
  - MapLibre `fitBounds`는 줌을 평면 기준으로 계산하고 pitch는 그대로 적용한다. 3D 경로 맞춤에서 가까운 쪽(아래) 끝이 여백에 조금 걸칠 수 있다(필요하면 나중에 3D용 여백·줌 보정).
- 하늘(sky)은 데스크탑 기본 스타일 값을 그대로 쓴다(2D에서는 보이지 않음).
- 내 위치 점·정확도 원·경로 선은 지형 위에 그린다(MapLibre가 지형 고도에 맞춘다).

### 15.3 구조
- 모드 enum `MobileMapViewMode`(`FLAT_2D`, `TERRAIN_3D`) — `src/mobile/model`.
- 저장 읽기·쓰기 순수 함수 `src/mobile/util/MapViewModeStorage.ts`(이탈 기준 저장과 같은 모양 — 저장소 모양·`localStorage` 얻기는 둘 다 `src/mobile/util/DeviceStorage.ts`를 쓴다).
- 모드별 카메라 값(pitch·maxPitch·지형 사용 여부·제스처 허용)을 돌려주는 순수 함수(`HikingMapCamera.ts` 또는 새 파일).
- 스타일: `createMobileMapStyle`은 지금처럼 지형 없이 만들고, 3D로 바꿀 때 `setTerrain`으로 켠다.

### 15.4 테스트
- 저장: 없음 → 2D, `1` → 3D, 이상한 값 → 2D, 저장소 오류 → 2D, 쓰기.
- 모드별 카메라 값: 2D → pitch 0·maxPitch 0·지형 없음·기울이기/회전 막음, 3D → pitch 60·지형 1.3·허용.

## 16. 현장 제보 (2026-12-08)

`docs/Spec.md` F22를 모바일 계획 상세(현재 위치) 화면에 붙인다.

- 지도에 현장 제보 마커(공용 레이어·클러스터). 누르면 하단 시트(종류·메모·경과 시간·만료까지·내 제보면 삭제).
- 하단 "제보" 버튼 → 작성 시트. 위치는 최근 위치(정확도 100 m 이내, 2분 안)가 있으면 그 위치, 없으면 지도 가운데 십자선(머리·정보 덩어리를 뺀 영역의 가운데 = 지도 중심). "지도에서 위치 고르기"로 십자선 모드 전환("이 위치로"/"취소" — 취소하면 작성 시트로). 지도를 아직 불러오지 못했으면 바로 십자선 모드. 십자선 모드의 "이 위치로"는 지도가 준비되기 전에는 잠근다. 작성·제보 시트가 열리면 첫 조작 요소로 포커스를 옮긴다.
- 비로그인 → 로그인 창(F12-A, "제보하려면 로그인해 주세요."). 오프라인이면 안내만(대기열 없음).
- Android 뒤로 버튼: 작성 시트·십자선 모드·제보 시트를 먼저 닫는다(로그인 창 다음, 이탈 기준 시트보다 먼저 — 십자선 모드는 작성 시트로 돌아가고, 작성 시트는 닫힌다. 제출 중에는 닫지 않는다).
- 지도 레이어는 늘 켠다(모바일에는 레이어 패널이 없다). 계획 상세를 나가면 작성·제보 시트를 닫는다.
- 테스트: 위치 선택 규칙, 뒤로 버튼 순서.

## 17. M2 상세 스펙 — 오프라인 팩 (F32, 2026-12-09)

`docs/Spec.md` 로드맵의 F32. 계획 하나를 통신 없이 쓰기 위해 경로 주변 지도와 계획을 기기에 미리 받는다. 계획 상세(= 현재 위치 화면)에서 "오프라인 저장"을 눌러 받는다.

### 17.1 결정 사항
- 기본 지도는 **OpenFreeMap에서 경로 주변 타일만** 받는다(자체 호스팅 안 함 — 9절 미결정 1).
- **Plus 전용**: `PaidFeature.OFFLINE_PACK`("오프라인 지도"). 기존 `usePaidFeature`/`selectCanUseFeature`를 그대로 써서 베타 개방이면 모두에게 열린다. 서버 SQL·마이그레이션은 바꾸지 않는다 — 앱에서만 잠근다(받는 자료가 모두 공개 지도라 서버가 지킬 것이 없다). 잠금 표시는 6절 규칙대로 결제·웹 구독 유도 없이 안내 문구만.
- 이미 받은 팩은 구독이 끝나도 지도·계획을 계속 쓰고 지울 수 있다(새로 받기·다시 받기·이어 받기만 잠근다).
- 위성영상·등산로·POI·날씨는 넣지 않는다(17.10).

### 17.2 팩 내용 (`src/mobile/util/OfflinePackTiles.ts` — 순수 함수)
| 내용 | 주소 | 범위 |
|---|---|---|
| 계획 | — | `RoutePlan` 전체(받은 시점 복사본, `validateRoutePlan`으로 정규화) — 매니페스트에 |
| 기본 지도 벡터 타일 | OpenFreeMap TileJSON(`BASE_MAP_TILES_URL`)의 `tiles[0]` 템플릿 — 버전이 박힌 주소라 받을 때마다 TileJSON에서 읽는다 | 경로 양쪽 2 km, 줌 10–14 |
| 음영기복·지형 DEM | `MapStyle.TERRARIUM_TILES` | 같은 범위, 줌 10–12 |
| 글리프 | `MapStyle.GLYPHS_URL`, 스타일 폰트 스택(`LABEL_FONT`)의 `0-255` | 팩끼리 공용으로 한 번만 |

- 범위 계산: 경로 점마다(점 사이가 버퍼의 절반보다 멀면 사이에 점을 넣는다) ±2 km 경계 상자를 줌별 웹 메르카토르 타일로 바꿔 합집합(중복 제거). 잘못된 좌표(NaN·범위 밖)는 뺀다. 빈 경로면 0장.
- 상한: 벡터 + DEM 합 2,000장. 넘으면 최대 줌을 14 → 13 → 12…로 낮춘다(DEM 최대 줌은 min(12, 벡터 최대 줌)). 줌 10까지 낮춰도 넘으면 받지 않는다("경로가 없거나 너무 깁니다").
- 받기 전 확인 시트에 "지도 타일 약 N장"(벡터 + DEM). 용량은 받은 뒤 실제 바이트 합.

### 17.3 저장 레이아웃 (`OfflinePackPaths`·`OfflinePackManifest`)
```
<앱 데이터 폴더>/offline-packs/
  <packKey>/manifest.json
  <packKey>/base/<z>/<x>/<y>.pbf
  <packKey>/dem/<z>/<x>/<y>.png
  glyphs/<폰트 스택(영문·숫자 밖은 _)>/<range>.pbf   # 공용
```
- `packKey` = `plan-` + 계획 id UTF-8 바이트의 소문자 16진수. 계획 id를 경로에 그대로 넣지 않는다(64자 넘거나 빈 id는 거부). 폴더 목록에서 읽은 이름도 이 형식(`^plan-(hex){1,256}$`)일 때만 팩으로 본다.
- 경로는 위 함수만 만들고, 저장소 어댑터가 쓰기·읽기·지우기 전에 한 번 더 검사한다(`isSafeOfflinePackPath`: `offline-packs`로 시작, 칸마다 영문·숫자·`_-.`만, `.`·`..`·빈 칸 없음).
- 저장소 포트 `OfflinePackStoragePort`(바이트·텍스트 쓰기/읽기, 크기, 목록, 폴더 지우기) + 어댑터 `OfflinePackStorageAdapter`(`Filesystem`, `Directory.Data`, 바이너리는 base64 — `Base64Bytes`).
- 매니페스트(버전 1): `packKey`·`planId`·`ownerUserId`(받은 계정)·`plan`·`savedAt`·`status`(`OfflinePackStatus` DOWNLOADING/COMPLETE)·`plannedTileCount`·`baseTiles`·`demTiles`(실제로 저장한 "z/x/y" — 404로 건너뛴 타일은 없다)·`byteSize`(타일 바이트 합, 공용 글리프 제외)·`minZoom`·`baseMaxZoom`·`demMaxZoom`.
- 읽을 때 형태를 모두 검증하고(계획은 `validateRoutePlan`, 폴더 이름·계획 id·packKey 일치) 하나라도 틀리면 **손상**(`OfflinePackEntryState.CORRUPT`) — 열 수 없고 삭제만 된다.

### 17.4 내려받기 (`src/mobile/offline/OfflinePackDownloader.ts`)
- fetch 함수와 저장소 포트를 주입받는다. 순서: 계획 검증 → 범위 계산 → 기존 매니페스트 확인 → TileJSON → 매니페스트 "받는 중" 쓰기 → 벡터·DEM·글리프를 동시에 6개씩 받기(진행률 콜백) → 매니페스트 "완료".
- 404·204(바다 같은 빈 칸)는 건너뛴다. 네트워크 오류·408·429·5xx는 2번 다시 시도(600ms·1200ms 뒤)하고 그래도 실패하면 실패. 그 밖의 응답(403 등)은 바로 실패. 하나가 실패하면 나머지를 멈춘다.
- 취소(`AbortSignal`) 지원. 실패·취소면 매니페스트는 "받는 중"으로 남고, 다시 누르면(같은 계정) **이어 받기** — 이미 있는 파일은 요청하지 않는다. 완료된 팩을 다시 받으면 **갱신**(계획 복사본·타일 덮어쓰기). 공용 글리프는 있으면 늘 건너뛴다.
- 요청 주소는 코드에 있는 고정 접두사만 허용한다(`OfflinePackSources.isAllowedOfflinePackUrl`): `https://tiles.openfreemap.org/`, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/`, `https://demotiles.maplibre.org/font/` — https, 사용자 정보·포트·쿼리·해시·`..` 없음. TileJSON 템플릿도 `https://tiles.openfreemap.org/`로 시작하고 `{z}{x}{y}`가 있어야 한다(아니면 BLOCKED_URL).
- 요청에 사용자 정보·토큰을 넣지 않는다: `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, 헤더 없음.
- 실패 종류 `OfflinePackFailureKind`(OFFLINE·NETWORK·STORAGE·INVALID_PLAN·BLOCKED_URL·CANCELLED)로 화면 문구를 정한다(원문 오류는 보이지 않는다). 오프라인이면 시작하지 않는다.

### 17.5 지도 프로토콜 (`OfflinePackProtocol`, `trailpack://`)
- 모바일 스타일(`createMobileMapStyle`)만 바꾼다: 기본 지도 벡터 소스는 TileJSON `url` 대신 `tiles: ['trailpack://base/{z}/{x}/{y}']`(minzoom 0, maxzoom 14), DEM 두 소스(음영·지형)는 `trailpack://dem/{z}/{x}/{y}`, `glyphs`는 `trailpack://glyphs/{fontstack}/{range}`. 데스크탑·웹 `createBaseStyle`은 그대로다.
- 셸이 처음 그려질 때(지도를 만들기 전) `addProtocol`로 한 번 등록한다(`OfflinePackRuntime.startOfflinePackRuntime`). 처리기 시그니처는 MapLibre `AddProtocolAction`(`(params, abortController) => Promise<{ data }>`).
- **로컬 우선**: ① 저장한 파일이 있으면 그것 — 타일은 "종류/z/x/y → packKey" 메모리 색인으로 바로 찾는다(앱 시작·팩 변경 때 이 계정의 **완료된** 팩으로 만든다, 같은 타일은 최근 팩). 글리프는 공용 폴더. ② 없으면 온라인일 때 원래 주소에서 받는다(벡터는 TileJSON에서 템플릿을 한 번 받아 메모리에 둔다, 쿠키 없음). 온라인 기본 지도 404·204는 빈 타일. ③ 오프라인이고 파일도 없으면 기본 지도는 빈 타일(0바이트), DEM·글리프는 오류.
- 글리프는 스타일 폰트 스택·올바른 256 단위 범위만 받는다(로컬·원격 모두). 주소 형식이 틀리면 오류.

### 17.6 화면 — 계획 상세
- 하단 버튼 줄 위에 "오프라인 저장"을 한 줄 전체로 둔다(기존 이탈 기준·GPX 내보내기·제보 버튼은 아래 줄에 그대로). 상태(`describeOfflinePackButton`, `OfflinePackButtonKind`):
  - 없음(손상 포함) → "오프라인 저장" → 시트 "지도 타일 약 N장을 받습니다…"(받기/취소, 위성영상·등산로·날씨는 담지 않는다는 안내).
  - 받는 중 → "받는 중 42% · 취소"(누르면 멈춤 — 끊긴 팩으로 남는다).
  - 완료 → "저장됨 · 12.3 MB" → 시트(다시 받기 — Plus일 때만, 삭제 → 확인, 닫기).
  - 끊김·실패 → "이어 받기"(바로 이어 받는다).
  - Plus 잠김 → "오프라인 저장 · Plus 전용": 누르면 안내 토스트(`PAID_FEATURE_DESCRIPTIONS[OFFLINE_PACK]`, 결제 유도 없음), 비로그인이면 로그인 창. 구독 확인 중이면 비활성.
- 시트는 `HikingOverlay.OFFLINE_PACK_SHEET`(셸이 관리 — Android 뒤로 버튼이 닫는다). 결과 토스트: 완료 "오프라인 지도를 저장했습니다.", 삭제 "오프라인 지도를 삭제했습니다.", 실패는 종류별 문구, 취소는 없음.
- **오프라인일 때 지도**: `navigator.onLine === false`(`online`/`offline` 이벤트 — `useOnlineStatus`)면 위성 레이어를 숨기고 일반 지도 레이어를 보인다. 다시 온라인이면 위성으로 돌린다. 판단은 순수 함수 `resolveMobileBaseMapVisibility`(데스크탑 `resolveBaseMapVisibility`와 같은 규칙), 적용은 `useMobileOfflineBaseMap`(데스크탑 `useLayerControlSync`와 같은 레이어 묶음 `STANDARD_MAP_LAYER_IDS`·`PLACE_LABEL_LAYER_IDS`).
- 오프라인 배너(`HikingBannerKind.OFFLINE`, 차분한 색 `HikingBannerTone.INFO`, 이탈·일몰 배너 아래): 이 계획의 팩이 있으면 "오프라인 — 저장한 지도를 표시합니다", 없으면 "오프라인 — 저장한 지도가 없어 지도가 보이지 않을 수 있습니다".

### 17.7 계획 목록·계정
- 계획 탭: 목록 읽기가 실패했거나(로그인 상태 ERROR) 기기가 오프라인이고 이 계정의 완료된 팩이 있으면 오류 화면 대신 **팩에 든 계획 목록**(`MobilePlanListStatus.OFFLINE_PACKS`)을 보인다 — 머리에 "오프라인 저장본입니다. 연결되면 최신 계획을 불러옵니다."(온라인 읽기 실패면 "계획 목록을 불러오지 못해 오프라인 저장본을 보여 드립니다." + 다시 시도). 눌러서 상세를 열 수 있다(셸은 계정 목록에 없는 계획이면 팩의 복사본을 쓴다). 온라인 목록에서는 팩이 있는 계획 행에 "오프라인" 배지.
- 세션이 만료된 채(비로그인) 오프라인이어도 팩을 열 수 있다: 로그인할 때마다 계정 id를 기기에 남기고(`localStorage` `trail-studio.mobile.offline-owner.v1`), 비로그인이면 그 마지막 계정의 팩만 보인다.
- **다른 계정의 팩은 보이지 않는다**: 매니페스트의 `ownerUserId`가 지금(또는 마지막으로 알려진) 계정과 같은 팩만 목록·색인에 들어간다. 다른 계정으로 로그인하면 이전 계정의 팩 파일을 지운다.
- **로그아웃(설정의 "로그아웃")하면 이 기기의 팩 파일을 모두 지운다**(`offline-packs/` 통째로 — 공용 글리프 포함, 남긴 계정 id도). 받는 중이면 멈추고 쓰던 파일이 끝나길 기다린 뒤 지운다. 지운 다음 로그아웃한다(지우기가 실패해도 로그아웃은 한다).
- 세션 만료·계정 전환(`resetUserData` — `onUserDataReset`)에서는 받는 중인 것만 멈추고 파일은 지우지 않는다 — 산에서 세션이 끊겨도 팩을 쓸 수 있게(5.5).

### 17.8 화면 — 설정
- "오프라인 지도" 묶음(구독 아래, `MobileSettingsGroupView`): 합계 "팩 N개 · 24.6 MB"와 "계정에서 로그아웃하면 이 기기의 오프라인 지도를 모두 지웁니다.", 팩마다 계획 이름·"12.08 (화) 21:30 저장 · 12.3 MB"(받다 만 팩은 "받다 멈춤", 손상은 "손상된 오프라인 지도"), "삭제" → 같은 줄에서 "취소/삭제" 확인. 팩이 없으면 안내 한 줄.

### 17.9 테스트
- 타일 범위(`OfflinePackTiles.test.ts`): 타일 좌표, 점 하나의 줌별 개수, 합집합 중복 제거, 듬성한 경로 채우기, 줌 범위, 상한으로 줌 낮추기·넘침, 빈 경로·잘못된 좌표.
- 경로·매니페스트(`OfflinePackManifest.test.ts`): packKey 인코딩·거부, 폴더 이름 검사, 레이아웃, 위험한 경로 거부, 매니페스트 왕복·손상 판정·계획 정규화, 허용 주소, TileJSON 템플릿, base64.
- 내려받기(`OfflinePackDownloader.test.ts`, 가짜 fetch·메모리 저장소): 정상 완료, 쿠키 없음, 진행률, 404·204 건너뛰기, 재시도 후 실패·재시도 후 성공·403 즉시 실패, 취소, 이어 받기(있는 파일 건너뜀), 갱신, 허용하지 않은 호스트 거부, 잘못된 계획, 저장 실패.
- 프로토콜(`OfflinePackProtocol.test.ts`): 주소 읽기, 로컬 우선(타일·글리프), 없으면 네트워크, 색인에 있지만 파일 없음, 404·204 빈 타일, 오프라인이면 빈 타일·실패(네트워크 없음), 모르는 폰트 스택 거부.
- 서비스(`OfflinePackService.test.ts`): 받으면 목록·색인, 세션 만료 뒤에도 마지막 계정 팩, 다른 계정 팩 숨김·색인 제외, 다른 계정 로그인 시 삭제, 로그아웃 시 모두 삭제, 오프라인이면 시작 안 함, 팩 삭제, 손상 팩, 형식 밖 폴더 무시, 취소 뒤 "받는 중".
- 화면 판단(`OfflinePackDisplay.test.ts`): Plus 잠금·베타 개방·문구, 버튼 상태, 진행률, 용량·확인·실패 문구, 오프라인 배너, 설정 행, 색인, 계획 탭 상태 확장(`resolvePlanListStatus`)·머리 안내, 오프라인 레이어 가시성, 모바일 스타일 프로토콜(데스크탑 그대로), 뒤로 버튼.

### 17.10 확인 항목 (기기)
- iOS 시뮬레이터·Android 기기에서 받기 → 비행기 모드 → 앱 다시 시작(세션 만료 포함) → 계획 탭에 오프라인 저장본 → 상세에서 일반 지도·음영·지명이 보이고 현재 위치·진행률이 동작.
- 받는 중 앱을 내렸다 올리기·비행기 모드로 끊기 → "이어 받기"로 마저 받기.
- 온라인 복귀 시 위성영상으로 돌아오는지, 실제 `addProtocol` DEM(이미지) 디코딩·3D 지형.
- 팩 하나의 실제 용량(예상: 수~수십 MB)과 받는 시간, 공용 서버 요청 수.
- 로그아웃 → 팩 폴더가 지워지는지(설정 목록·파일).

### 17.11 범위 밖
- 등산로·POI(F17 타일) — 지금 모바일 화면이 그리지 않는다. 그리게 되면 팩에 넣는다.
- 날씨 스냅숏(Open-Meteo) — 모바일 화면에 날씨가 없다.
- 위성영상(Esri) — 이용 조건상 오프라인 저장하지 않는다.
- 기본 지도 자체 호스팅(PMTiles 등) — OpenFreeMap 경로 주변 타일로 충분한지 써 보고 다시 정한다.
- 서버 강제(Plus 확인을 서버에서) — 공개 지도 자료라 앱 잠금만 둔다.
- 갱신할 때 더는 범위에 없는 옛 타일 정리(덮어쓰기만 한다 — 용량 합은 새 목록 기준), 등산로 데이터 "업데이트 있음" 표시, 팩 하나 용량 상한(MB) — 타일 수 상한으로 대신한다.

## 18. 비로그인 인기 코스 미리 보기 (2026-12-11)

로그인하지 않은 사람도 앱에서 무엇을 할 수 있는지 바로 보도록, 모바일 웹(F33)처럼 인기 코스를 가상 등산으로 둘러보게 한다.

- 계획 탭이 비로그인이면 로그인 안내 아래에 "인기 코스 미리 보기" 목록을 둔다. 코스 데이터는 웹과 같은 `FeaturedCourses.json`(6개)이고 줄마다 코스 이름·산 이름·거리·누적 상승·예상 시간을 보인다.
- 코스를 누르면 탭 바 없이 전체 화면 미리 보기: 3D 지형 지도에 코스 선, 왼쪽 위 "‹ 목록"·코스 이름, 아래 시트에 산 이름·지표·소개와 "가상 등산"·"로그인하고 내 계획 보기".
- "가상 등산"은 웹과 같은 가상 등산 컨트롤러(`FlythroughController`)를 조감 시점(ORBIT)으로 쓴다. 저장된 경로 고도로 프로파일·누적 시간을 만들어 경로 스토어에 넣는다(`buildCourseFlythroughRoute`). 재생하는 동안 시트 대신 재생·일시 정지, 진행 막대, 끝내기 줄을 보이고, 끝내면 코스 전체가 보이게 돌아온다.
- Android 뒤로 버튼은 미리 보기 → 목록. 로그인하면 미리 보기를 닫고 계획 목록을 불러온다.
- 이용 지표(F34): 코스 열기 `COURSE_OPEN`, 가상 등산 시작 `FLYTHROUGH_START`(courseId).
- 위치 추적·오프라인 저장·제보는 미리 보기에 없다(로그인한 계획 상세의 기능).


## 19. iOS 출시 설정 (2026-12-11)

- **기기**: iPhone 전용(`TARGETED_DEVICE_FAMILY = 1`), 세로 고정. 화면이 하단 시트 중심 세로 배치라 가로·iPad는 지원하지 않는다. 필요 기기 `arm64`.
- **서명 팀**: `SUZ336H4W3`(Sign in with Apple·App Store 팀). 이 Mac의 Xcode → Settings → Accounts에 해당 Apple 계정이 있어야 서명된다.
- **버전**: 첫 출시 1.0 (빌드 1). 업로드할 때마다 `CURRENT_PROJECT_VERSION`을 올린다.
- **암호화 수출 규정**: HTTPS만 쓰므로 `ITSAppUsesNonExemptEncryption = false`(업로드마다 묻지 않게).
- **개인정보 매니페스트** `ios/App/App/PrivacyInfo.xcprivacy`: 추적 없음. 수집 — 이름(소셜 로그인 프로필)·이메일·사용자 ID·현장 제보 위치(정확한 위치)·계획과 제보 내용(앱 기능), 이용 기록·설치별 식별 번호(이용 통계). 모두 계정과 연결. 사유가 필요한 API는 앱 코드에서 직접 쓰지 않는다(Capacitor·플러그인은 자체 매니페스트 포함).
- **App Store Connect 개인정보 라벨**은 위 매니페스트와 같게 적는다: 연락처 정보(이름·이메일), 식별자(사용자 ID·기기 ID), 위치(정확한 위치), 사용자 콘텐츠(기타), 사용 데이터(제품 상호작용). 추적 없음. 2026-12-11 게시 완료.
- **스토어 등록 정보**: 설명·키워드·URL·스크린샷 원본은 `docs/store/ios/`(`Listing.md`)에 둔다.
