# TRAIL STUDIO — 등산 계획 데스크탑 앱 설계 스펙 (구 Ridgeline, F23)

## 1. 목표

실제 위성영상·고도(DEM)·등산로·기상 데이터를 조합해, 산을 **실제로 오르는 것처럼** 미리 확인하고 계획을 세우는 Electron 데스크탑 앱.
디자인은 Palantir(Blueprint / Ontology) 풍의 전문가용 분석 도구 스타일이며 **다크 모드만** 지원한다.

## 2. 기술 스택

| 영역      | 선택                                                             |
| --------- | ---------------------------------------------------------------- |
| 셸        | Electron 45 + electron-vite 6 (main / preload / renderer)        |
| UI        | React 19 + TypeScript 6 (strict)                                 |
| 지도      | MapLibre GL JS 6 — 3D terrain, sky, hillshade, free camera       |
| 3D 렌더링 | three.js 0.187 — MapLibre 커스텀 레이어(나무 스프라이트)         |
| 상태      | zustand 5                                                        |
| 천문      | suncalc                                                          |
| 서버      | Supabase(인증 + Postgres) — `@supabase/supabase-js` 2.x (F12)    |
| 웹 빌드   | Vite 8 (`vite.web.config.ts` — 같은 렌더러를 정적 웹앱으로 빌드) |
| 테스트    | vitest 5                                                         |
| 품질      | eslint 10 (flat config) + typescript-eslint, prettier            |

## 3. 데이터 소스 (모두 API 키 불필요)

| 데이터          | 소스                                                                                                                                                                                                    | 비고                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 위성영상        | Esri World Imagery 래스터 타일 `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false` (영상이 없는 확대 수준은 404 → 낮은 확대 수준 타일을 늘려 그린다)                                                                          | 출처 표기 필수                                                                          |
| 일반 지도·지명  | OpenFreeMap 벡터 타일(OpenMapTiles 스키마, OSM 데이터) TileJSON `https://tiles.openfreemap.org/planet`                                                                                                  | 키·가입 불필요, 출처 표기 필수(© OpenMapTiles, © OpenStreetMap contributors) — F15      |
| 고도(DEM)       | AWS Terrain Tiles (Terrarium PNG) `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`                                                                                             | maxzoom 15, 3D 지형·음영·고도 샘플링 공용                                               |
| 국내 등산로·POI | 자체 정적 타일 `<공개 웹 주소>/trail-tiles/v1/` — OSM 한국 추출본 + 산림청 등산로로 미리 생성 (F17)                                                                                                          | 범위 밖(국외)은 아래 Overpass                                                           |
| 등산로·POI·건물 | OpenStreetMap Overpass API — 기본 `https://overpass-api.de/api/interpreter`, 미러 `https://overpass.kumi.systems/api/interpreter`(데스크탑만)·`https://maps.mail.ru/osm/tools/overpass/api/interpreter` | 길(path/footway/track/steps), 봉우리, 대피소, 약수터, 전망대, 건물. 미러에 시차 헤징    |
| 기상            | Open-Meteo `https://api.open-meteo.com/v1/forecast`                                                                                                                                                     | 정상 고도 기준 시간별 예보                                                              |
| 지명 검색       | Nominatim `https://nominatim.openstreetmap.org/search`                                                                                                                                                  | 공용 서비스에서 호출(요청 간격 1.1초, 데스크탑은 일반 User-Agent 지정, 개인정보 미포함) |
| 일출·일몰       | suncalc (로컬 계산)                                                                                                                                                                                     |                                                                                         |
| 현장 사진       | Wikimedia Commons API `https://commons.wikimedia.org/w/api.php` (geosearch)                                                                                                                             | 공용 서비스에서 호출(익명 CORS `origin=*`), 저작자·라이선스 표기 필수, 지역별 편차 큼   |
| 동서트레일      | 산림청 숲나들e 동서트레일 노선도 GPX(`ewt_gpx.zip`)·코스정보 PDF(2026-10-01 기준) — 개발용 스크립트로 `src/shared/data/EastWestTrail.json`을 만들어 앱에 묶는다 (F19) | 이용 조건(숲나들e 이용 조건·공공누리 유형) 미확인 — 확인 전 운영 배포 금지, 출처 표기 |

데이터 API 호출(등산로 타일(F17) / Overpass / Open-Meteo / Nominatim / Commons)은 플랫폼 중립 **공용 서비스**(`src/shared/service`)가 수행한다. 데스크탑은 main 프로세스에서 호출해 IPC로 renderer에 전달하고, 웹은 브라우저에서 직접 호출한다(CORS). 타일(위성·DEM·일반 지도 벡터 타일)은 renderer가 직접 로드한다(CSP에서 해당 호스트·경로만 허용).
등산로·건물(Overpass, 7일)·국내 등산로 타일(매니페스트 1일, 칸 7일 — F17)·기상(30분)·사진(7일) 응답을 캐시한다 — 데스크탑은 `userData/cache` 디스크 캐시, 웹은 IndexedDB(최대 200개, 오래 저장한 것부터 정리). 신선도 판정은 양쪽이 같은 함수를 쓴다(저장 후 기간 초과·저장 시각이 미래면 미스).

## 4. 기능

### F1. 산 탐색

- 좌측 패널에 큐레이션된 한국 명산 목록(이름, 고도, 지역, 좌표) — 최소 20개. 산림청 자료의 산을 더한 전체 목록은 F18.
- 검색창: 목록 필터 + Enter 시 Nominatim 검색 결과 표시.
- 산 선택 → 지도가 해당 산으로 flyTo, 반경 내 등산로/POI 로드.

#### F1-B. 지도 위 지명 검색 (2026-12-08)

산 목록과 별개로, 지도 위 검색창에서 지명(도시·동네·역·산·명소 등)을 찾아 그 위치로 지도만 옮긴다. 데스크탑·웹 공통(`src/renderer`), 모바일 앱은 범위 밖.

- **위치·표시**: 지도 왼쪽 위(경로 도구 막대와 겹치지 않게 같은 줄 맨 앞 또는 바로 아래)에 검색창 하나. 가상 등산(플라이스루) 중에는 숨긴다. 자리표시 문구 "지명 검색", 지우기 버튼(입력이 있을 때).
- **검색**: Enter로만 검색한다(입력할 때마다 자동 검색하지 않는다 — Nominatim 이용 정책: 자동완성 금지, 초당 1회). 기존 `window.hike.searchPlace`(같은 `GeocodeService` 간격 제한 공유)를 쓴다. 더 새 검색에 밀린 요청(`SupersededRequestError`)은 조용히 무시한다. 실패하면 토스트("지명 검색에 실패했습니다…").
- **결과 목록**: 검색창 아래 드롭다운, 최대 8개, 이름(굵게) + 주소 표기(한 줄 말줄임). 결과가 없으면 "검색 결과가 없습니다". 위·아래 화살표로 이동, Enter로 선택, Esc는 목록 닫기(목록이 없으면 입력 지우기), 바깥 클릭 시 닫기. 접근성: `role="combobox"`/`listbox`/`option`, `aria-expanded`, `aria-activedescendant`.
- **이동**: 결과를 고르면 지도만 옮긴다 — 산 선택·등산로 불러오기·계획은 바꾸지 않는다.
  - Nominatim `boundingbox`(남·북·서·동)가 있으면 그 범위로 `fitBounds`(여백 80px, 최대 줌 15, 지금 기울기·방위 유지). 범위가 아주 작거나 없으면 그 점으로 줌 15 `flyTo`.
  - 고른 위치에 임시 표시(핀/점 + 이름 라벨)를 하나 둔다. 다른 결과를 고르거나 검색창을 지우면 바뀌거나 사라진다. 지도 스타일이 다시 로드돼도 표시가 유지되거나 다시 그려진다.
- **모델**: `GeocodeResult`에 선택 필드 `bounds?: { south, north, west, east }`를 더한다(Nominatim `boundingbox` 문자열 4개를 숫자로 해석, 하나라도 잘못되면 생략). 기존 산 탐색 검색은 그대로 동작한다.
- **상태**: 산 탐색 검색(`ExploreStore.query`)과 별도의 스토어(예: `MapSearchStore`)에 입력·결과·상태·선택 위치를 둔다. 로그아웃·사용자 데이터 초기화와는 무관(개인 데이터 아님).
- **테스트**: `boundingbox` 해석(정상·잘못된 값), 이동 방식 결정 순수 함수(범위 fitBounds vs 점 flyTo, 아주 작은 범위 기준), 검색 상태 흐름(Enter 검색 → 결과, 밀린 요청 무시, 실패 → 오류 상태), 키보드 탐색 인덱스 계산.

### F2. 3D 지형 뷰

- 위성영상을 DEM 지형 위에 드레이프. 지형 과장(1.0–2.0) 조절.
- 레이어 토글: 배경 지도(위성영상 ↔ 일반 지도 선택 — F15) / 지명·도로명 / 음영기복(hillshade) / 등산로 / POI / 하늘·안개.
- 등산로는 난이도(sac_scale)별 색상. POI는 종류별 심볼 + 라벨.
- 주차장 POI는 지도 마커와 객체 탭의 객체 목록·노드 수에 내놓지 않는다(`PoiVisibility.ts`). 데이터는 그대로 받아 탈출로 분석의 하산 지점 후보(F28)와 등산로 끝 지명(F26)에만 쓴다. (2026-12-09)
- 커서 위치의 좌표·고도를 하단 상태바에 실시간 표시.

### F3. 경로 계획

- 지도 클릭으로 웨이포인트 추가 → 가장 가까운 등산로 그래프 노드로 스냅(허용 반경 150 m, 벗어나면 무시하고 알림).
- 연속 웨이포인트 사이를 등산로 그래프 A* 최단경로로 연결.
- 웨이포인트 삭제 / 마지막 취소 / 전체 초기화 / 경로 뒤집기.
- 경로가 확정되면 DEM에서 고도를 샘플링(약 20 m 간격)해 고도 프로파일 생성.

### F4. 경로 분석

- 총 거리, 누적 상승/하강, 최고·최저 고도, 평균·최대 경사, 예상 소요 시간(Tobler), 난이도 등급.
- 예상 소요 시간은 구간 경사(dh/dx)를 −1~1(±100%)로 제한해 Tobler 공식에 넣는다. DEM 결측·이음매(예: 북위 37° 부근 고도 구멍)로 생기는 비정상 경사가 시간을 사실상 무한대로 키우지 않게 하기 위해서다(경사 통계·누적 상승은 그대로).
- 일조 계산(F6)은 예상 도착 시각이 유효한 날짜가 아니면 하지 않고 비워 둔다(예외로 화면이 깨지지 않게). 판정은 공용 도메인(`DaylightPlanner`)에 둔다.
- 고도 프로파일 차트(SVG): 경사도 구간별 색, 호버 시 지도 위 마커와 동기화, 웨이포인트·가상등산 현재 위치 표시.
- 구간(웨이포인트 사이)별 표: 거리 / 상승 / 하강 / 시간.
- **DEM 튀는 값 보정**: AWS Terrain Tiles(Terrarium) 줌 14 타일에는 주변보다 수천 m 낮은 깨진 픽셀이 섞여 있다(2026-12-07 확인 — 예: 경북 봉화 북위 37.000° 부근 타일 `14/14054/6377`의 한 행 전체가 −5,734 m, 대전 `14/13992/6408`에 −2,053 m 한 점, 태안 `14/13941/6404`에 −1,316 m 한 점. 같은 자리의 줌 13·15 타일은 정상). 그대로 보간하면 산 중턱에서 −20 ~ −350 m가 나와 최저 고도·최대 경사·누적 상승이 크게 틀어진다. 그래서 앱의 고도 샘플러(`ElevationSampler` — 경로 프로파일, 산 정상 고도 대체값, 나무 밑동 고도가 함께 쓴다)는 타일을 풀 때 픽셀마다 **타일 안 이웃 픽셀(최대 8개 — 가장자리는 5개, 모서리는 3개)의 중앙값**과 비교해 차이가 **200 m를 넘으면 그 중앙값으로 바꾼다**(짝수 개면 가운데 두 값의 평균). 판정은 원래 값만 보고 한 번에 한다(바꾼 값으로 다시 판정하지 않는다). 순수 함수 `removeElevationSpikes(heights, size)`(`src/shared/domain/elevation/ElevationSpikeFilter.ts`)로 둔다.
  - 이웃 8개 중 절반 넘게 깨졌으면(깨진 행 두 줄이 붙어 있는 경우 등) 바로잡지 못할 수 있다.
  - 지도 3D 지형·음영기복(MapLibre가 타일을 직접 그림)과 산 목록 생성 스크립트(F18)의 DEM 읽기에는 이번에 적용하지 않는다. 그래서 깨진 픽셀 자리에서는 지형에 파인 홈이 그대로 보이고, 그 위 나무(F9·F10)는 보정한 고도에 서서 떠 보일 수 있다.

### F5. 가상 등산 (플라이스루)

- 경로를 따라 카메라가 등산자 시점(지면 위 낮은 고도, 진행 방향 응시)으로 이동.
- 재생 / 일시정지 / 배속(1×–16×) / 스크럽 / 시점 전환(1인칭 · 추적 · 조감).
- HUD: 현재 고도, 경사, 진행 거리/잔여 거리, 방위, 출발 후 예상 경과 시간·예상 시각.

### F6. 기상·일조

- 선택한 산의 시간별 예보(기온, 체감, 풍속, 강수확률, 운량) 48시간.
- 출발 일시 입력 → 예상 하산 시각 계산, 일몰 대비 여유 시간 표시. 일몰 이후 하산이면 경고.
- 시민 박명 종료 이후 출발은 다음 날 일출·일몰과 비교하며, 산행 구간이 어느 날의 일출→일몰과도 겹치지 않으면 전 구간 야간 산행으로 보고 여유 시간 대신 야간 장비 경고를 표시한다.
- 산행 구간 중 일출→일몰 밖에 있는 시간(어둠 속 이동, 여러 날에 걸친 산행·극야·백야 포함)을 함께 계산해 표시하며, 30분 이상이면 경고색과 '어둠 속 이동' 경고를 띄운다. 성공(녹색)은 어둠 속 이동이 30분 미만이고 일몰 여유가 60분 이상일 때만이다.

### F7. 계획 저장·내보내기

- 계획(산, 웨이포인트, 경로, 출발 시각, 메모)을 `userData/plans/*.json`으로 저장/불러오기/삭제(웹은 IndexedDB — F11). 같은 계획의 쓰기·삭제는 호출 순서대로 처리하고, 쓰기 도중 남은 임시 파일은 시작 시 정리한다.
- GPX 내보내기(저장 대화상자) / GPX 가져오기(트랙을 경로로 로드).

### F8. 현장 사진 (Wikimedia Commons)

- 산 선택 시 등산로와 같은 영역의 좌표 달린 사진을 불러온다(최대 200장, 디스크 캐시 7일). 실패해도 다른 기능에 영향 없음.
- 지도에 사진 핀 레이어(토글 가능, 밀집 시 클러스터). 핀 클릭 → 객체 인스펙터에서 사진 객체(미리보기, 제목, 설명, 촬영 위치·일시, 저작자, 라이선스, "Commons에서 보기").
- 산·경로 객체의 연결 객체에 사진 포함(경로는 150 m 이내). 사진이 없으면 빈 상태 안내.
- 가상 등산 중 현재 위치 300 m 이내의 가장 가까운 사진을 지도 위 카드로 표시(저작자·라이선스 포함).
- 이미지는 `upload.wikimedia.org` / `thumb.wikimedia.org` 썸네일만 로드(CSP img-src에 추가). 그 외 호스트의 URL은 공용 데이터 서비스(파서·캐시 타입 가드)에서 걸러낸다.

### F9. 장면 사실감 (가상 등산)

실사 3D 메시는 국내 데이터가 없어(구글 실사 3D 타일 한국 미제공) 현재 데이터로 장면을 연출한다. 모두 레이어 패널의 "장면" 섹션에서 개별 토글 가능하며 기본값은 켜짐. 계획(평면 조망) 화면의 가독성을 해치지 않도록 **가상 등산 중에만** 적용하고 종료 시 원래 스타일로 되돌린다.

- **시간대 조명**: `출발 시각 + 현재 지점까지의 예상 경과 시간`의 태양 위치(고도·방위)로 하늘·지평선·안개 색, 위성영상 밝기·채도, 음영기복의 광원 방위와 세기를 바꾼다. 나무·건물은 광원을 흰색으로 두고 색 자체에 밝기 계수(10단계 양자화, 위성영상 밝기 비율 이하)를 곱해 어둡게 해 밤에도 지형보다 밝게 뜨지 않고 색조·면 음영이 남게 한다(계수 단계가 바뀔 때만 갱신). 낮/골든아워/박명/밤 4단계 사이는 부드럽게 보간. 해가 박명 아래로 지면(태양 고도 −6°~−12°) 음영기복 광원 방위를 태양 방위에서 북서 315°(달빛 가정)로 서서히 옮기고, −12° 이하에서는 315°로 고정한다. 음영기복·입체 광원 고도는 태양 고도를 8–85°로 묶어 쓴다(해가 지평선 아래여도 음영이 사라지지 않게). 시간대 조명을 끄고 날씨 효과만 켜면 운량에 따라 음영기복과 입체 광원 세기를 함께 낮춘다. 적용할 값이 직전과 같으면(예: 깊은 밤에 방위만 바뀜) 스타일을 갱신하지 않는다. HUD에 현재 시간대와 태양 고도 표시.
- **3D 나무**: 경로 양쪽 회랑(기본 250 m) 안에 결정적(시드 고정) 분포로 나무를 세운다. 등산로 위(여유 4 m)는 비우고, 위성영상의 해당 지점 픽셀이 식생색일 때만 심으며(암반·시설 제외), 나무 색은 그 픽셀 색을 기준으로 한다. 최대 1만 5천 그루(피처 약 6만 개 이하), 지형 위 fill-extrusion(줄기 + 위로 갈수록 좁아지는 수관 단)으로 렌더링. 수관은 좌표 해시로 침엽수형(뾰족, 3단)과 활엽수형(둥근 편, 2단)을 섞고, 위 단일수록 색을 조금 밝게 한다. 맨 위 단은 더 가까운 줌에서만 그린다. 후보 위치·솎기 순위는 경로와 무관한 고정 원점(경위도 0°) 격자 칸으로 정해 경로를 조금 바꿔도 같은 장소의 나무가 유지된다. 위성영상 타일은 한 번에 최대 64장이라 긴 경로는 일부 구간에만 나무가 설 수 있으며, 이때 레이어 패널에 "일부 구간만"으로 표시한다.
- **날씨 효과**: 현재 예상 시각의 예보(WMO 코드·강수량·운량)에 따라 안개/비/눈 효과를 지도 위에 표시하고 흐린 날은 그림자를 약하게 한다. 예보 범위 밖이면 효과 없음.
- **건물 입체화**: 경로 주변 300 m(경로 폴리라인 버퍼)의 OSM 건물을 높이값으로 입체 표시(사찰·대피소·탐방지원센터 등). 공용 데이터 서비스가 경로를 단순화(허용 오차 15 m, 최대 400점)해 Overpass `around` 질의로 조회하고(최대 3000동, 캐시 7일, 캐시 키는 단순화·반올림된 경로의 SHA-256 해시 — Web Crypto가 없으면 캐시 없이 조회), 상한에 닿으면 레이어 패널에 "상한 도달"로 표시한다. Overpass는 미러에 시차 헤징(15초 간격 — 평소 응답 10–30초를 고려, 앞선 요청이 실패하면 즉시 다음)으로 요청해 가장 먼저 성공한 응답을 쓰고 나머지는 취소한다.
- 성능: 나무·건물은 가상 등산에 들어갈 때(토글 켜짐) 한 번 만들고, 같은 경로(좌표 내용이 같음)면 가상 등산을 나갔다 다시 들어와도 재생성하지 않는다. 계획 화면에서 경로를 고치는 동안에는 만들지 않으며, 프레임마다 재생성 금지. 나무 생성은 경로 단순화·작은 거리 인덱스 칸으로 계산량을 줄이고, 샘플링·피처 생성을 묶음 단위로 나눠 메인 스레드를 양보한다. 조명 갱신은 태양 고도 변화가 의미 있을 때만(스로틀).

### F10. 실사 나무 스프라이트

F9의 도형 나무(fill-extrusion)를 실사 스캔 모델에서 미리 렌더링한 사진 스프라이트로 교체한다.

- 에셋: Poly Haven(CC0) 포토스캔 모델 3종(활엽수·전나무·소나무)을 개발용 스크립트(`npm run sprites`)로 8방향 투명 PNG 아틀라스로 렌더링해 `src/renderer/assets/trees/`에 둔다. 원본 모델은 저장소·앱에 넣지 않는다. 출처·라이선스는 같은 폴더 `LICENSE.md`.
- 렌더링: MapLibre 커스텀 레이어(three.js) 위에 인스턴싱한 빌보드로 그린다. 각 나무는 카메라 방위에 맞는 방향 셀을 고르고(8방향, 나무마다 고정 회전 오프셋으로 변주), 수직축 기준으로 카메라를 향한다. 밑동은 지형 고도(과장 배율 포함)에 놓고, 지형에 가려지는 나무는 깊이 테스트로 가린다.
- 배치·식생 판정·그루 수 상한(1만 5천)·수종 혼합(좌표 해시)·높이 변주는 F9 그대로. 단, 활엽수 스프라이트는 수관 폭이 높이의 약 1.5배라 높이를 0.75배로 보정한다. 위성영상 픽셀 색으로 스프라이트 색조를 살짝 맞춘다(곱셈 틴트).
- 시간대 조명: F9의 밝기 계수로 스프라이트를 어둡게 하고, 골든아워에는 지평선 색조를 약하게 입힌다. 색조는 태양 고도 −6°에서 0으로 시작해 0°까지 선형으로 올라가 0°~6°에서 최대, 6°~12°에서 다시 0으로 선형으로 줄어든다(경계에서 끊기지 않게 부드럽게 페이드). 조명 값은 지도 화면 React 렌더를 거치지 않고 레이어에 전달해 다시 그린다. 알파 컷아웃으로 가장자리 헤일로를 없앤다.
- 표시 조건(가상 등산 중 + "나무" 토글), 생성 시점(가상 등산 진입 시 한 번), 종료 시 복원은 F9와 같다. WebGL 컨텍스트 손실·맵 제거 시 리소스를 해제한다.
- 밑동 고도: 나무 생성 시 DEM 타일로 한 번 구한다. 고도 타일이 빠진 나무만 스프라이트에서 제외하고(이웃 값으로 채우지 않는다) 나머지는 스프라이트로 그리며, 제외가 있으면 상태 표시에 "일부 구간만"으로 알린다. 전부 실패할 때만 이번 생성을 도형 나무로 대체한다. 경로 변경·가상 등산 종료 시 진행 중인 고도 샘플링도 취소한다.
- 지연 로드: three.js(별도 청크)와 아틀라스 PNG는 앱 시작 시가 아니라 처음 필요할 때(처음 가상 등산에 들어가거나 스프라이트 묶음이 처음 생길 때) 불러온다.
- three.js 모듈·아틀라스 로드, 레이어 추가(스타일이 이미 로드된 상태의 예외 포함), 셰이더·렌더에 실패하면 기존 도형 나무로 대체한다. 대체 경고는 사유 종류(고도 일부 제외·고도 전부 실패·스프라이트 실패)마다 한 번씩 콘솔에 남긴다.

### F11. 웹 버전

같은 화면(렌더러) 코드를 브라우저에서 서버 없이 실행하는 정적 웹앱을 함께 제공한다.

- 실행·빌드: `npm run dev:web`(HTTPS, 데스크탑 dev 서버와 다른 포트 5183; `.cert/` 인증서가 없으면 경고를 출력하고 HTTP로 뜬다 — `npm run cert`로 발급), `npm run build:web` → `dist-web/`(정적 호스팅 가능, 상대 경로 base).
- 실행 환경: **보안 컨텍스트(https 또는 localhost)** 가 필요하다. 아니면 앱을 시작하지 않고 안내 문구를 표시한다. 시작에 실패해도 빈 화면 대신 한글 오류 문구를 표시한다.
- 플랫폼 경계: 렌더러는 `window.hike`(`HikeApi`)만 사용한다. 데스크탑은 preload(IPC), 웹은 브라우저 구현을 시작 시 주입한다. 렌더러 코드에 플랫폼 분기를 흩뿌리지 않는다. `src/shared`·`src/web`·`src/renderer`에서 `electron`·`node:*` import는 lint로 금지한다.
- 데이터 서비스 공용화: 등산로 타일(국내 등산로 — F17)·Overpass(국외 등산로·건물)·Open-Meteo·Nominatim·Commons 조회 로직은 플랫폼 중립 모듈로 두고, HTTP·캐시·저장소만 포트/어댑터로 주입한다(데스크탑: Node fetch + 디스크 캐시 + userData 파일, 웹: 브라우저 fetch + IndexedDB). 캐시 기간·신선도 판정·입력 검증·타입 가드·Nominatim 1.1초 간격(간격을 기다리는 검색은 최신 하나만 남기고 앞선 대기 검색은 취소)·Overpass 시차 헤징(15초)은 양쪽이 같다.
- 웹 저장소: 계획과 조회 캐시는 IndexedDB 연결 하나를 공유한다. 3초 안에 열리지 않으면(열기 이벤트가 오지 않거나 다른 탭 때문에 blocked) 메모리 저장소로 시작한다(탭을 닫으면 사라짐). 어댑터는 작업마다 연결을 받으며, 브라우저가 연결을 닫으면(사이트 데이터 삭제 등) 다음 작업에서 다시 열고 닫힌 연결 오류는 한 번 재시도한다. 시작 시 영구 저장(`navigator.storage.persist`)을 요청하고(실패 무시), 계획 저장이 용량 초과로 실패하면 조회 캐시를 비운 뒤 한 번 재시도한다.
- 웹에서의 대체: 계획 저장/목록/삭제는 IndexedDB, GPX 내보내기는 파일 다운로드, 가져오기는 파일 선택(크기 상한·형식 검증 동일; cancel 이벤트를 지원하지 않는 브라우저는 창 포커스가 돌아온 뒤 파일이 없으면 취소로 처리), 외부 링크는 데스크탑과 같은 검증(https만, 2048자 이하, 사용자 정보가 든 URL 거부) 후 `noopener,noreferrer` 새 탭.
- 보안: 웹 빌드도 CSP `<meta>`를 넣는다. 허용 대상은 실제 호출 대상만이다 — img-src: 위성 타일(server.arcgisonline.com)·사진 썸네일(upload.wikimedia.org, thumb.wikimedia.org), connect-src: 위성 타일, DEM 버킷 경로(`https://s3.amazonaws.com/elevation-tiles-prod/`), demotiles.maplibre.org, Overpass 미러 2곳(overpass-api.de, maps.mail.ru), api.open-meteo.com, nominatim.openstreetmap.org, commons.wikimedia.org. 웹 전용으로 `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`을 더한다. 스타일은 `style-src 'self'`(인라인 `<style>` 금지)와 `style-src-attr 'unsafe-inline'`이다(데스크탑 production도 같고, dev 서버는 HMR이 `<style>`을 넣으므로 인라인 허용). 클릭재킹 방지(`frame-ancestors`)는 meta로 전달할 수 없으므로 정적 호스팅 시 응답 헤더(예: `Content-Security-Policy: frame-ancestors 'none'`)로 설정해야 한다. 요청에 개인정보를 넣지 않는다. 브라우저는 User-Agent를 바꿀 수 없으므로 기본값을 쓴다.
- 데스크탑과의 차이(문서화): 저장 데이터는 브라우저별이며 사이트 데이터 삭제 시 사라진다. Overpass는 브라우저 호출(CORS)이 확인된 미러만 쓴다 — 현재 overpass-api.de, maps.mail.ru 2곳(overpass.kumi.systems는 2026-12-03 확인 시 무응답이라 CORS를 확인하지 못해 제외, 데스크탑은 3곳). 그래서 웹의 시차 헤징 단계가 데스크탑보다 하나 적다. 공개 API의 CORS·요청 제한 정책에 따라 일부 조회가 데스크탑보다 자주 실패할 수 있고, 실패 시 기존 오류 표시를 그대로 쓴다. 창 타이틀바 등 데스크탑 전용 여백은 웹에서 제거한다.

### F12. 서버 연동·로그인 (Supabase)

서버는 Supabase(인증 + Postgres)를 쓴다. 로그인 없이도 앱을 쓸 수 있고(F12-A 지연 로그인), 계정이 필요한 기능을 쓸 때 로그인을 띄운다. 소셜 로그인(OAuth)만 지원한다. 계획·사용자 설정·즐겨찾기·최근 본 산을 계정에 저장한다.

**설정**

- 환경 변수: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`(공개용 anon/publishable 키만 — service_role 키는 어떤 경우에도 클라이언트에 넣지 않는다), `VITE_AUTH_PROVIDERS`(쉼표 구분, 기본 `google,kakao`, 허용값 `google`·`kakao`·`github`·`apple`, 알 수 없는 값은 무시, 중복 제거, 결과가 비면 기본값).
- `.env.local`에 두고 git에 올리지 않는다(`.gitignore`에 `.env*.local`). 형식은 `.env.example`에 둔다. 데스크탑 main·renderer와 웹이 같은 변수명을 읽는다.
- URL은 `https:`만 허용한다(로컬 Supabase용으로 `http://127.0.0.1`·`http://localhost`는 예외). 경로·쿼리·사용자 정보가 붙은 URL은 거부하고 origin만 쓴다. 키는 공백 없는 20–4096자. 서버 전용 키(`sb_secret_` 접두사, 또는 JWT 형식(점 3부분, payload를 base64url 디코드한 JSON — 서명은 검증하지 않음)이면서 `role`이 `anon`이 아닌 키 — 예: `service_role`)는 별도 사유(`SECRET_KEY`)로 거부하고, 설정 안내 화면에 "service_role/secret 키는 넣을 수 없습니다. 이 키가 노출됐다면 Supabase 에서 즉시 재발급하세요" 경고를 보여 준다(빌드 시 CSP origin 계산도 같은 검증을 거쳐 아무것도 더하지 않는다). 키 값은 오류·로그에 넣지 않는다.
- `VITE_*`는 번들에 정적으로 치환되므로, 앱이 설정을 무효 처리해도 키 문자열이 산출물에 남는다. 그래서 빌드 설정(`electron.vite.config.ts`·`vite.web.config.ts`·`vite.mobile.config.ts`)이 loadEnv 결과를 같은 검증(`CloudBuildGuard`)에 넣어 `SECRET_KEY` 사유면 build와 dev(serve) 모두 시작하지 않고 실패한다("VITE_SUPABASE_ANON_KEY 에 service_role/secret 키가 들어 있습니다. 클라이언트에는 anon/publishable 키만 넣을 수 있습니다. 이 키가 노출됐다면 Supabase 에서 재발급하세요." — 키 값은 넣지 않는다). 설정 없음·형식 오류(MISSING·INVALID)는 빌드를 막지 않고 앱이 설정 안내 화면을 보여 준다. 비밀 키 판정은 형식 검사보다 먼저 하며 값 전체가 아니라 값 안을 본다 — 값 어디에든 `sb_secret_`가 있거나, 값 안의 JWT 모양 부분 문자열(점으로 이어진 base64url 3부분 — `Bearer `·따옴표·공백·앞뒤 다른 글자가 붙어도) 중 payload `role`이 `anon`이 아닌 것이 하나라도 있으면 `SECRET_KEY`다(정상 anon JWT·`sb_publishable_` 키는 통과). JWT 판정은 base64url 부분 끝의 `=` 패딩(개수 제한 없음)·URL 인코딩된 패딩 `%3D`(대소문자 무관)·표준 base64 문자도 받아들여 패딩으로 판정을 피하지 못하게 한다(패딩을 떼고 payload를 디코드한다). 판정에 쓰는 정규식·문자열 처리는 입력 길이에 선형이다.
- 설정이 없거나 잘못되면 앱 대신 **설정 안내 화면**(필요한 변수명과 `docs/ServerSetup.md` 안내)을 보여준다. 우회 경로는 두지 않는다.
- Supabase 프로젝트 생성, OAuth 공급자 등록, 마이그레이션 적용 절차는 `docs/ServerSetup.md`에 적는다.

**로그인**

- 로그인은 **로그인 창**(F12-A)에서 한다. 설정된 공급자마다 버튼 하나.
- PKCE 흐름(`flowType: 'pkce'`)을 쓴다. 세션은 supabase-js가 localStorage에 보관하고 자동 갱신한다. 교환하지 않고 끝난 시도(취소·시간 초과·콜백 오류)의 PKCE verifier 항목(`…-flow-<flowId>-code-verifier`·`…-flows-code-verifier`)은 supabase-js가 관리한다(최대 5개를 넘으면 오래된 것부터 지우고, 로그아웃 때 모두 지운다) — 앱은 정상 로그인 경로에서 이 항목을 직접 지우지 않는다.
- **웹**: 현재 페이지(origin + pathname)를 redirect URL로 삼아 페이지 이동으로 로그인한다. 돌아오면 `code`를 세션으로 교환하고 주소에서 `code`·`error` 계열 쿼리를 지운다(history.replaceState). 두 탭이 동시에 로그인해도 각자의 PKCE verifier로 교환하도록, 이동 전에 흐름 id(`flowId`)를 sessionStorage(`ridgeline.oauth-flow-id.v1`)에 남겼다가 교환할 때 넘기고 지운다.
- **데스크탑**: 시스템 브라우저로 인가 URL을 열고, 루프백 `http://127.0.0.1:47821/auth/callback`으로 돌아온다.
  - main 프로세스는 로그인 시도 동안만 `127.0.0.1`에 바인드해 듣는다. 다음 요청은 400: 요청 URL(경로 + 쿼리)이 8192자를 넘음, absolute-form 요청 대상(`/`로 시작하지 않음), `Host` 헤더가 정확히 `127.0.0.1:<듣는 포트>`가 아님(DNS rebinding 방어), Sec-Fetch 위반(아래). 그 밖에 `GET /auth/callback`이 아니거나 대기 중이 아닌 요청은 404. 콜백을 한 번 받으면 닫는다. 3분 안에 오지 않으면 닫고 null. 새 로그인 시도는 이전 대기를 취소한다. 포트를 쓸 수 없으면 한글 오류로 reject.
  - 응답은 "앱으로 돌아가세요" 정적 HTML(스크립트 없음, `Cache-Control: no-store`). 완료 문구는 교환할 `code`가 있을 때만 보여 주고, 콜백에 `error`가 있거나 `code`·`error`가 모두 없으면 "로그인을 완료하지 못했습니다. Trail Studio 앱으로 돌아가 다시 시도해 주세요."로 바꾼다(어느 경우든 대기는 콜백 URL로 끝나고 서버를 닫는다). 콜백의 쿼리 값을 응답 HTML에 넣지 않는다.
  - 웹페이지의 img·fetch 등 하위 요청으로 수신을 소모시키지 못하도록 `Sec-Fetch-Dest`가 있으면서 `document`가 아니거나, `Sec-Fetch-Mode`가 있으면서 `navigate`가 아니면 400(헤더가 없으면 허용).
  - 인가 URL은 설정된 Supabase origin의 `/auth/v1/authorize`로 시작하는 https(또는 로컬 예외) URL만 연다. 그 밖은 거부.
  - renderer는 받은 `code`(1–2048자, 제어문자 없음)를 세션으로 교환한다. 콜백에 `error`가 있으면 한글 안내, `code`·`error`가 모두 없으면 교환하지 않고 "로그인하지 못했습니다. 다시 시도해 주세요."로 실패 처리한다.
- **모바일**(Capacitor 앱, `docs/MobileSpec.md` 11.4): 인가 URL을 앱 안 로그인 시트(iOS SFSafariViewController, Android Custom Tabs)로 열고, 딥링크 `trailstudio://auth/callback`으로 돌아온다. 시트를 닫거나 5분 시간 초과면 안내 없이 취소로 끝난다.
- `HikeApi` 추가: `getOAuthRedirectUrl(): Promise<string>`, `beginOAuth(authorizeUrl: string): Promise<string | null>`(데스크탑·모바일: 콜백 URL 전체 반환·시간 초과(모바일은 시트 닫기 포함) 시 null, 웹: 페이지를 이동시키고 resolve하지 않는다).
- 로그인 창(F12-A): 공급자 버튼은 텍스트 버튼(외부 로고 이미지 없음). 진행 중에는 버튼을 막고 진행 표시와 취소 버튼을 보여 주며 포커스를 취소 버튼으로 옮긴다. redirect URL이 앱으로 돌아오는 주소(데스크탑 루프백 또는 모바일 딥링크)면 "브라우저에서 로그인을 마치면 자동으로 돌아옵니다"를 안내한다. 취소는 이 시도의 결과를 버리는 것이며(늦게 온 콜백은 교환하지 않음) 루프백 수신은 3분 시간 초과나 다음 로그인 시도 때 닫힌다. 시간 초과(null — 모바일 딥링크의 null은 안내 없이 취소)·콜백 오류·교환 실패는 한글 안내로 바꾼다(콜백의 `error_description`·Supabase 원문은 쓰지 않는다).
- 세션 확인 중에는 대기 화면을 보여 준다. 본 화면(`AppShellView`, 지도·three.js 포함)은 세션 확인이 끝나면 로그인 여부와 상관없이 지연 로드·마운트한다(F12-A의 마운트 규칙). supabase-js도 설정이 유효할 때 처음 필요한 순간 별도 청크로 불러와 클라이언트를 한 번만 만든다.
- 로그아웃: 이 기기의 세션을 지우고(`signOut({ scope: 'local' })` — 네트워크가 없어도 로컬 세션은 지워진다) 사용자 데이터 스토어(계획 목록·즐겨찾기·최근 본 산·가져오기 배너·현재 경로·선택·탐색 결과·사진·가상 등산·레이어 설정)를 초기화한 뒤 비로그인 상태로(본 화면을 새로 마운트하고 로그인 창은 열지 않는다 — F12-A). 인증 클라이언트의 로그아웃이 실패(throw·오류 결과)해도 로그아웃은 끝난다. supabase-js(auth-js 2.120)의 `local` 로그아웃은 이 기기의 세션을 먼저 지우고 SIGNED_OUT을 알린 뒤 서버에 refresh token 폐기를 요청하고, 그 요청이 네트워크 오류 등으로 실패하면 오류 결과를 돌려준다. 그래서 오류 결과일 때는 세션 항목(저장 키 `sb-<ref>-auth-token`)이 아직 남아 있을 때만 이 기기의 세션 저장 항목(그 저장 키와 그 키로 시작하는 `-user`·verifier 항목)을 직접 지우고, 이미 지워졌으면 아무것도 지우지 않는다(서버 요청을 기다리는 사이 다시 로그인했다면 늦은 삭제가 새 세션·진행 중인 verifier를 지우지 않게). throw 하면 세션 항목이 남아 있을 때만 직접 지운다. 직접 지웠거나 throw로 끝난 경우에는 로그아웃 알림(SIGNED_OUT)이 온다고 장담할 수 없으므로, 그 알림을 받았을 때와 같은 정리(명시적 로그아웃 뒤 알림 무시 해제·되돌린 계정 기록 삭제)를 앱이 직접 한다 — 이미 대기 중인 알림이 먼저 처리되도록 알림과 같은 다음 틱에 한다. 그래야 다음 로그인 전에도 다른 탭의 로그인·토큰 갱신 알림을 받는다. 계정 상태 시작이 실패한 상태에서도 로그아웃은 시작을 다시 기다리지 않고 세션을 지운다. 타이틀바의 계정 메뉴(표시 이름 또는 이메일, 로그아웃 — Esc·바깥 클릭으로 닫힘, ↓로 열기, 키보드로 항목 선택)에서 한다.
- 인증 상태가 바뀌면(로그아웃·토큰 만료·다른 탭 로그아웃) 비로그인 상태로 돌아간다(로그아웃 외에는 안내 문구와 함께 로그인 창을 연다 — F12-A). 계정이 바뀌면 이전 계정의 데이터가 화면에 남지 않아야 한다 — 비동기 조회는 시작할 때의 계정 세션을 잡아 두고, 끝났을 때 세션이 바뀌었으면 결과를 버린다. 어떤 서버 요청이든 인증 만료로 분류되면 로그아웃 처리한다. 인증 알림은 종류(로그인·로그아웃·토큰 갱신·사용자 변경)로 구분해, 세션은 로그인 알림에서만 새로 열고 토큰 갱신·사용자 변경은 이미 열린 같은 계정의 정보만 갱신한다(명시적 로그아웃 뒤 늦게 온 알림이 세션을 다시 열지 않게). 취소한 로그인 시도의 교환이 뒤늦게 성공하면 이 기기의 세션을 지워(`signOut({ scope: 'local' })`) 되돌리고, 취소 직후 새 시도는 앞 시도의 교환이 끝난 뒤 시작해 그 결과가 계정을 바꾸지 않게 한다. 이 대기의 상한은 15초(`SIGN_IN_SETTLE_TIMEOUT_MS`)다 — 넘기면 새 시도를 시작하지 않고 "이전 로그인 처리가 끝나지 않았습니다. 잠시 후 다시 시도해 주세요."로 실패시킨다(늦게 끝난 앞 교환이 세션 저장소를 덮어쓸 수 있어 겹쳐 진행하지 않는다). 그 뒤 앞 교환이 성공하면 새 시도가 없으므로 기존처럼 되돌린다. 한 번 시간 초과로 실패시킨 앞 교환은 "버린 교환"으로 표시해 그다음 시도부터는 기다리지 않는다(앞 교환이 영영 끝나지 않아도 다시 로그인할 수 있게). 버린 교환이 나중에 성공하면: 그 사용자가 지금 로그인된 사용자와 같으면 그대로 두고, 로그인된 세션이 없으면 기존처럼 `signOut({ scope: 'local' })`로 되돌리고, 다른 사용자로 로그인된 상태면(세션 저장소가 덮였을 수 있으므로) 로그아웃시키고 "다른 로그인 처리와 겹쳐 로그아웃했습니다. 다시 로그인해 주세요."를 보여 준다. 단, 버린 교환이 끝났을 때 새 시도가 아직 진행 중이면(브라우저 대기 중이거나 교환은 끝났지만 계정 세션을 열기 전) 곧바로 로그아웃하지 않는다 — 로그아웃은 supabase-js가 진행 중인 시도의 PKCE verifier까지 지워(`_removeSession`) 그 시도를 실패시키거나 막 저장된 세션을 지우기 때문이다. 대신 늦게 성공한 사용자 id만 기록해 두고 진행 중인 시도가 끝날 때 정리한다: 그 시도가 같은 사용자로 성공하면 그대로 두고, 다른 사용자로 성공하면(세션 저장소가 덮였을 수 있으므로) 위와 같이 안내와 함께 로그아웃시키고, 실패·취소·시간 초과로 끝나면 그때 `signOut({ scope: 'local' })`로 되돌린다(취소 직후 새 시도는 이 되돌리기가 끝난 뒤 시작한다). 기록해 둔 동안 그 사용자의 로그인 알림은 무시한다. 버린 교환이 끝나지 않았다는 이유만으로 다른 탭의 로그인 알림을 무시하지 않는다 — 진행 중인 시도가 있는 동안만 무시하고(그 시도의 결과가 계정을 정한다), 버린 교환이 늦게 성공한 알림은 위 처리(되돌린 계정·기록해 둔 사용자)로 거른다. 계정 상태 시작(세션 확인·인증 구독)이 실패하면 구독을 해제하고 캐시를 비워 안내 문구와 함께 로그인 창을 열고, 다음 호출(로그인 버튼 등)이 다시 시작한다(다시 시작하는 동안에도 대기 화면으로 바꾸지 않는다 — 대기 화면은 첫 세션 확인 때만). 로그아웃·계정 전환 시 떠 있던 토스트도 지우고, 경로 분석·계획 불러오기·GPX 가져오기·저장·삭제가 끝났을 때 계정이 바뀌었으면 스토어 쓰기와 토스트를 하지 않는다.

#### F12-A. 지연 로그인 (로그인 없이 쓰기)

앱을 열면 로그인 화면이 아니라 곧바로 본 화면이 뜬다. 로그인은 계정이 필요한 순간에만 띄운다.

**앱 게이트**

- 설정 오류 → 설정 안내 화면, 세션 확인 중 → 대기 화면은 그대로. 그 밖(`SIGNED_OUT`·`SIGNING_IN`·`SIGNED_IN`)은 모두 본 화면을 보여 준다. 전체 화면 로그인 게이트는 없앤다.
- 본 화면 key(새로 마운트하는 기준): 비로그인 → 로그인은 **다시 마운트하지 않는다**(그리던 경로·선택을 유지해 로그인 뒤 바로 저장할 수 있게). 로그인 → 로그아웃, 계정 A → 계정 B 전환은 새로 마운트한다(이전 계정의 데이터가 남지 않게 — 기존 사용자 데이터 초기화도 그대로 한다). 순수 함수 `nextShellKey(previous, userId)`(이전 key와 지금 로그인된 사용자 id → 다음 key)로 계산해 테스트한다. 대기 화면은 첫 세션 확인 때만 보이고, 시작 실패 뒤 다시 시작(세션 확인)하는 동안에는 본 화면·로그인 창을 그대로 둔다.
- 비로그인 → 로그인이 되면 계획 목록을 다시 불러온다(기존 마운트 시 불러오기에 더해). 즐겨찾기·최근 본 산·설정·구독은 기존처럼 세션을 열 때 불러온다. 비로그인 동안 바꾼 레이어 설정은 로그인 뒤 서버 설정을 불러오면 기존 규칙(불러오는 동안 바꾼 값 우선)대로 처리한다.

**로그인 창**

- 기존 로그인 화면 내용(공급자 버튼, 진행 표시·취소, 오류 안내, 개인정보처리방침)을 본 화면 위 모달 대화상자(`role="dialog"`, `aria-modal`, 제목 "로그인")로 보여 준다. 닫기 버튼·Esc·바깥(배경) 클릭으로 닫는다. 로그인 진행 중에 닫으면 진행 중인 시도를 취소한다(기존 취소와 같다). 열릴 때 첫 공급자 버튼에 포커스, 닫히면 연 요소로 포커스를 돌려준다(가능하면).
- 상태: `AccountStore`에 `isLoginDialogOpen`과 `loginReason`(창 위에 보일 맥락 안내, 없으면 null)을 둔다. `openLoginDialog(reason?)`·`closeLoginDialog()`. 로그인에 성공하면(`SIGNED_IN`) 창을 자동으로 닫는다. 오류 문구는 기존 `errorMessage`를 그대로 쓴다.
- 부제는 맥락 안내가 있으면 그것을, 없으면 "계획·설정·즐겨찾기를 계정에 저장하려면 소셜 계정으로 로그인해 주세요."
- 웹 소셜 로그인은 페이지 이동이라 화면 상태가 사라진다. 그리던 경로는 보관했다가 돌아오면 다시 연다(2026-12-14):
  - 보관: 공급자 버튼을 누르면 로그인을 시작하기 직전에, redirect URL이 앱 복귀(루프백·딥링크)가 아닐 때만 지금 경로를 `sessionStorage`(`trail-studio.login-draft.v1`, 탭 단위)에 남긴다. 내용은 `RoutePlan` 모양(산·경유점·경로·출발 일시·메모·이름·시간표 설정)과 열어 둔 인기 코스 id(F33). 경유점이 2개 미만이면 남기지 않는다. 공유받은 계획을 보고 있었으면 남기지 않는다(F31 표지가 다시 연다). 분석 중이면 분석 결과 대신 지금 형상을 고도 없이 담는다.
  - 버림: 로그인 창을 닫거나 진행 중인 로그인을 취소하면 지운다. 30분(`LOGIN_DRAFT_MAX_AGE_MS`)이 지난 보관본은 쓰지 않는다.
  - 다시 열기: 본 화면이 마운트될 때 보관본을 한 번 꺼내(꺼내면 지운다) `validateRoutePlan`으로 검증하고, 지도가 준비되면(20초 안) 저장하지 않은 새 경로(planId 없음)로 연다. 인기 코스였으면 인기 코스로 연다. 그 사이 다른 경로가 열렸으면(공유 링크 등) 건드리지 않는다. 열었으면 토스트 "로그인 전에 작업하던 경로를 다시 열었습니다." 로그인에 실패했거나 취소하고 돌아와도 다시 연다.
  - 창 안 안내: "웹에서는 로그인하면 페이지가 새로 열립니다. 그리던 경로는 돌아오면 다시 열립니다." (redirect URL이 앱 복귀면 숨긴다)
  - 유지하지 않는 것: 지도 시점, 선택한 객체, 경로가 없을 때 고른 산, 편집 모드.

**로그인 창을 여는 곳**

| 계기 | 맥락 안내 |
| --- | --- |
| 타이틀바 "로그인" 버튼(비로그인일 때 계정 메뉴 자리), 모바일 설정 탭 계정 그룹의 "로그인" 버튼 | 없음 |
| 계획 저장(새로 저장·덮어쓰기·이름 바꾸기 등 기존에 "로그인한 뒤 이용해 주세요." 토스트를 띄우던 곳) | "계획을 저장하려면 로그인해 주세요." |
| 즐겨찾기 별 버튼 | "즐겨찾기는 로그인한 뒤 쓸 수 있습니다." |
| Plus 기능 잠금(`ensureFeatureAvailable`·잠금 뷰의 구독 버튼)·구독 화면 열기 | "Plus 기능은 로그인한 뒤 이용할 수 있습니다." (비로그인 상태에서는 구독 화면 대신 로그인 창을 연다) |
| 저장된 계획 섹션(데스크탑·웹 탐색 패널)·모바일 계획 탭의 "로그인" 버튼 | 없음 |
| 인증 만료·다른 탭 로그아웃·로그인 충돌로 비로그인이 됨 | 기존 안내 문구(`errorMessage`) |

- 명시적 로그아웃은 창을 열지 않는다(본 화면이 비로그인 상태로 새로 마운트된다).
- 세션 시작 실패(`restoreSession` 오류 문구가 있는 경우)·웹 결제 복귀를 버린 경우처럼 시작할 때 안내 문구가 있으면 그 문구와 함께 창을 연다.
- 웹에서 `?subscribe=1`로 비로그인 상태로 들어오면(다른 안내 문구가 없을 때) "Plus 기능은 로그인한 뒤 이용할 수 있습니다."와 함께 창을 연다. 구독 표지는 남겨 로그인한 뒤 구독 화면을 열고, 로그인하지 않고 창을 닫으면 표지를 버린다(나중에 로그인했을 때 뜻밖에 구독 화면이 열리지 않게).
- 로그인 창과 구독 화면은 함께 열리지 않는다(구독 화면은 로그인 상태에서만 열리고, 비로그인이 되면 사용자 데이터 초기화가 닫는다). 로그인 창이 열린 동안 본 화면은 `inert`로 막는다. 모바일 Android 뒤로 버튼은 로그인 창을 먼저 닫는다(`docs/MobileSpec.md` 14.2).
- 저장하려다 로그인 창이 열려 로그인한 경우 저장을 자동으로 이어서 하지 않는다 — 그리던 경로는 그대로 남아 있으므로 사용자가 저장을 다시 누른다.

**비로그인 상태의 화면**

- 타이틀바: 계정 메뉴 대신 "로그인" 버튼.
- 저장된 계획 섹션: 목록·개수 배지 대신 "로그인하면 계획을 계정에 저장하고 불러올 수 있습니다."와 "로그인" 버튼. 계획 목록 상태는 `IDLE`(기존 `refreshPlans`의 세션 없음 처리).
- 즐겨찾기·최근 본 산 섹션: 비어 있으므로 기존 규칙대로 숨긴다. 최근 본 산은 기록하지 않는다(기존과 같음).
- 기기 계획 가져오기 배너: 로그인 뒤에만(기존과 같음).
- 지도·산 탐색·경로 그리기·분석·GPX 가져오기/내보내기 등 계정 없이 되는 기능은 그대로 쓴다. 구독 상태가 없으므로 Plus 기능은 잠금(베타 개방 여부도 로그인 뒤에 읽는다).
- 모바일: 설정 탭 계정 그룹은 "로그인하지 않음"과 "로그인" 버튼, 구독 그룹은 숨기지 않고 "로그인하면 확인할 수 있습니다". 계획 탭은 목록 대신 위 안내와 "로그인" 버튼.

**테스트**

- `nextShellKey`: 처음(비로그인/로그인), 비로그인 → 로그인 유지, 로그인 → 로그아웃 변경, A → B 변경, 같은 계정 유지.
- `AccountStore`: 창 열기·닫기·맥락 안내, 로그인 성공 시 자동 닫힘, 진행 중 닫기 → 취소 호출(컨트롤러 수준).
- 서비스: 비로그인에서 계획 저장·즐겨찾기 토글·`ensureFeatureAvailable`·구독 화면 열기가 로그인 창을 맥락 안내와 함께 연다(구독 화면은 열리지 않는다). 로그인 상태 동작은 그대로.
- `AccountController`: 인증 만료·다른 탭 로그아웃 → 창 열림 + 안내, 명시적 로그아웃 → 창 안 열림, 비로그인 → 로그인 시 계획 목록 다시 불러오기.

**데이터 (모든 테이블 RLS: `auth.uid() = user_id`인 행만 select/insert/update/delete)**

마이그레이션은 `supabase/migrations/0001_Init.sql`. `user_id`는 `default auth.uid()`, `auth.users` 참조(`on delete cascade`).

| 테이블               | 키                        | 내용                                                    | 제한                              |
| -------------------- | ------------------------- | ------------------------------------------------------- | --------------------------------- |
| `plans`              | `(user_id, id text)`      | `data jsonb`(RoutePlan), `updated_at`                   | `data` 4 MB 이하, 계정당 200개    |
| `user_settings`      | `user_id`                 | `data jsonb`, `updated_at`                              | `data` 16 KB 이하                 |
| `favorite_mountains` | `(user_id, mountain_id)`  | `mountain jsonb`, `created_at`                          | `mountain` 4 KB 이하, 계정당 100개 |
| `recent_mountains`   | `(user_id, mountain_id)`  | `mountain jsonb`, `viewed_at`                           | `mountain` 4 KB 이하, 최근 20개만 남김(초과분 서버 정리) |

- 크기 제한은 check 제약으로, 개수 제한은 insert 트리거로 서버에서도 지킨다(클라이언트 검증만 믿지 않는다). `plans`·`favorite_mountains`는 한도를 넘는 insert를 거부하고(키 열만 읽어 같은 키의 upsert는 통과), `recent_mountains`는 거부하지 않고 insert 뒤 트리거(AFTER INSERT, security invoker, 계정 단위 advisory 잠금, RLS 아래 본인 행만)가 그 계정의 `viewed_at`이 오래된 초과분을 지운다. `viewed_at`은 서버 시각이다 — BEFORE INSERT OR UPDATE 트리거(security invoker, `search_path = ''`)가 `now()`로 정하므로 클라이언트는 보내지 않는다(보내도 무시된다). 기기 시계가 어긋나도 방금 본 산이 정리되지 않는다. `id`·`mountain_id`는 1–200자.
- **계획**: 로그인 상태에서는 서버가 유일한 저장소다. 목록은 `updated_at` 내림차순, 저장은 upsert, 삭제는 없는 id여도 성공. 서버에서 읽은 행은 기존 계획 검증기(`validatePlan`)를 통과한 것만 쓰고 깨진 행은 건너뛴다. 저장 시 `updatedAt`은 클라이언트 시각으로 갱신한다(검증·정렬은 `PlanLibraryService`의 함수를 재사용하되, 계정용 `CloudPlanLibrary`는 읽기 실패를 빈 목록으로 바꾸지 않고 저장소 오류를 호출마다 그대로 전달한다 — 동시 요청끼리 오류를 덮어쓰거나 가로채지 않는다).
- 계획 목록을 읽지 못하면(네트워크 등) 빈 목록으로 보이지 않도록 목록 상태를 오류로 두고 한글 토스트를 띄운다. 저장된 계획 섹션은 "계획 목록을 불러오지 못했습니다"와 "다시 시도" 버튼을 보여 주고 개수 배지를 숨긴다. 저장·삭제 실패는 분류(개수 한도 초과·크기 초과·네트워크)에 맞는 문구로 안내한다. `window.hike.listPlans/savePlan/deletePlan`(기기 저장소)은 로그인 상태의 계획 흐름에서 쓰지 않는다.
- **기기 계획 가져오기**: 기기에 저장된 계획(`window.hike.listPlans` — 이 배너에서만 쓴다)이 있으면 로그인 후 탐색 패널 위에 "기기에 저장된 계획 N개를 계정으로 가져오기" 배너를 한 번 보여준다(가져오기 / 닫기). 가져와도 기기 쪽은 지우지 않는다. 같은 id가 서버에 있으면 `updatedAt`이 더 최신인 쪽을 남기고(`selectPlansToImport`, 계정당 200개 한도 안에서 최신순), 올리는 계획은 `updatedAt`을 보존한다(저장 시각 갱신 없이 직접 upsert). 남은 자리는 서버의 실제 행 수(검증 전, 깨진 행 포함)로 계산한다. 서버 목록을 읽지 못하면 아무것도 올리지 않는다. 순서대로 올리다 처음 실패하면 멈추고, 가져온 개수·건너뛴 개수(서버가 같거나 최신·한도 초과)·실패 개수를 토스트로 알린다(개수 한도 거부로 멈췄으면 "오류"가 아니라 한도 안내). 요청 직전·직후마다 계정이 바뀌었는지 확인해 바뀌었으면 즉시 멈추고 스토어도 건드리지 않는다. 처리 여부는 계정별 localStorage 플래그(`ridgeline.device-plan-import.v1:<사용자 id>`)로 기억한다 — 닫기, 또는 하나 이상 올렸거나 올릴 것이 없을 때 남기고, 하나도 올리지 못하면 남기지 않고 배너를 유지한다.
- **설정**: 레이어 표시 여부(`LayerId`별)와 지형 과장. 로그인 직후 불러와 적용하고(알 수 없는 키 무시, 불리언 아닌 값 무시, 과장은 1.0–2.0으로 clamp, 형식이 깨졌으면 기본값), 바뀌면 1.5초 디바운스 후 upsert한다. 서버 값이 기본값으로 덮이지 않도록 불러오기가 끝난 뒤에만 저장을 시작하고, 불러오는 동안 사용자가 바꾼 값이 있으면 그 값을 서버 값으로 덮지 않고 불러오기 뒤 저장한다. 서버 값을 적용하는 중의 변경과 마지막으로 저장(적용)한 값과 같은 상태는 저장하지 않는다. 불러오기 실패는 한 번 안내하고 기본값으로 시작한다(이후 변경은 저장). 저장 실패는 세션당 한 번만 토스트. 로그아웃·계정 전환 시 대기 중인 저장을 취소하고 레이어를 기본값으로 되돌린다.
- **즐겨찾기**: 산 목록 행(별 아이콘 버튼, 호버·행 안 포커스·즐겨찾기 상태와 호버가 없는 기기에서 보임, 처리 중 `aria-busy`)과 산 인스펙터(현재 산일 때)의 별 버튼으로 토글(`aria-pressed`, 레이블 "<산 이름> 즐겨찾기"). GPX 임시 산에는 버튼이 없다. 탐색 패널에 "즐겨찾기" 섹션(최근 추가순, 비어 있으면 섹션을 숨긴다). 낙관적 갱신 후 실패하면 원래 자리(해제 전 이웃 순서 기준)로 되돌리고 토스트. 즐겨찾기 섹션에서 해제하면 포커스를 이웃 행의 별 버튼(마지막이면 산 탐색 섹션)으로 옮기고, 해제가 실패해 행이 되돌아오면 (그 사이 사용자가 포커스를 옮기지 않았으면) 그 행의 별 버튼으로 되돌린다. 마지막 항목이라 섹션이 사라졌다가 다시 나타나는 경우도 같다 — 새로 그려진 즐겨찾기 목록에서 그 행을 찾고, 아직 그려지지 않았으면 다음 프레임에 다시 찾는다(최대 10프레임, 넘으면 포기). 매 프레임 포커스가 옮겨졌는지 다시 확인한다. 100개면 추가를 막고 안내(서버 한도 초과 오류도 같은 안내). 응답을 기다리는 산의 재클릭은 무시한다.
- **최근 본 산**: 산을 선택하면(`selectMountain`) 기록한다(임시 산 `gpx-*`·`ewt-*`는 제외 — F19). 목록은 바로 갱신하고(최근 20개, 로컬 목록의 시각은 기기 시각), 같은 산은 맨 앞으로 옮겨 시각만 갱신. 서버에는 `viewed_at` 없이 upsert만 보내고(서버가 `now()`로 정함) 초과분은 서버 트리거가 지운다(로컬 목록이 서버와 달라도 — 다른 기기에서 바뀜·첫 불러오기 전 — 기록이 거부되지 않는다). 탐색 패널에 "최근 본 산" 섹션(최신순, 비어 있으면 숨김). 기록 실패는 조용히 무시(인증 만료만 로그아웃 처리).
- 즐겨찾기·최근 본 산을 불러오는 동안 생긴 낙관적 변경(별 토글·산 선택)은 응답에 다시 적용해 덮이지 않게 한다.
- 서버에서 읽은 `mountain`은 형식 검증(문자열 길이, 좌표 범위, 고도 유한수)을 통과한 것만 쓴다.
- 오류는 한글 메시지로 바꾼다(네트워크 실패, 인증 만료(401·PGRST301~303·JWT·세션 없음) → 비로그인 상태로 돌아가 로그인 창, 권한 없음(403·42501 — 로그아웃하지 않고 "서버 권한 설정을 확인해 주세요" 안내), 제한 초과). Supabase가 준 원문 메시지를 화면에 그대로 노출하지 않는다.

**보안**

- CSP `connect-src`에 설정된 Supabase origin 하나만 더한다(데스크탑·웹 모두, 빌드 시 환경 변수에서 유도. Realtime은 쓰지 않으므로 `wss:`는 넣지 않는다). 설정이 없으면 아무것도 더하지 않는다.
- 접근 통제는 RLS가 담당한다. 클라이언트는 `user_id`를 보내지 않고 서버 기본값(`auth.uid()`)에 맡긴다.
- 토큰·`code`·PKCE verifier를 로그·토스트·오류 메시지에 남기지 않는다.

**구조**

- `src/shared/cloud/` — 순수 로직(테스트 대상): `CloudConfig`(환경 값 파싱·검증), `AuthProvider` enum, `OAuthCallback`(콜백 URL 해석), `OAuthUrlRule`(인가 URL 허용 판정), `AuthorizeUrlValidator`(beginOAuth 입력 검증), `CloudEnvOrigin`(빌드 시 CSP용 origin), `CloudBuildGuard`(빌드·dev 시작 시 비밀 키 차단), `SettingsCodec`(설정 직렬화·검증), `MountainCodec`, `RecentList`(최근 목록 갱신·초과분 계산), `PlanMerge`(기기 계획 가져오기 병합), `CloudErrorMessage`.
- `src/renderer/cloud/` — 설정과 Supabase 클라이언트 생성·저장소. Supabase 호출은 얇은 포트 뒤에 두어 저장소·동기화 로직을 가짜 구현으로 테스트한다.
  - 포트와 Supabase 구현: `CloudGateway`(테이블 select·upsert·delete 포트)·`SupabaseGateway`, `AuthPort`(세션·인가 URL·code 교환·로그아웃·인증 알림)·`SupabaseAuthPort`, `CloudClient`(supabase-js 지연 로드·클라이언트 1회 생성), `CloudEnv`(`import.meta.env` 검증 결과), `CloudTable` enum.
  - 오류: `CloudRequestError`(분류 + 한글 문구, 원문 버림), `CloudErrorReporter`(인증 만료 → 등록된 로그아웃 처리).
  - 저장소: `CloudPlanRepository`(`PlanRepository` 구현, 실패를 분류된 오류로 전달), `CloudPlanLibrary`(계정 계획 목록·저장·삭제·가져오기, 원시 행 수 포함), `CloudSettingsRepository`, `CloudMountainRepository`(즐겨찾기·최근 본 산), `CloudSession`(계정별 저장소 묶음·현재 세션).
  - 흐름: `AuthService`(로그인·웹 콜백·세션 복원), `AccountController`(계정 상태·세션 수명), `AccountService`(실제 Supabase로 조립), `SettingsSync`, `FavoriteService`, `RecentService`, `DevicePlanImport`, `UserDataReset`, `AccountUserMapper`.
- `src/renderer/state/` — `AccountStore`, `FavoriteStore`, `RecentStore`, `DeviceImportStore`. `src/renderer/ui/account/` — 설정 안내(`SetupGuideView`)·세션 확인(`AccountSplashView`)·로그인 창(`LoginDialogView`)·계정 메뉴(`AccountMenuView`)·가져오기 배너(`DevicePlanImportBannerView`) 뷰와 `use*State` 훅. 스타일은 `src/renderer/style/Account.css`.
- `src/main/CloudEnv.ts` — main용 설정 검증 결과. `src/main/service/OAuthLoopbackServer.ts` — 데스크탑 루프백 수신. `src/web/OAuthRedirectAdapter.ts` — 웹 리디렉션.

**이번 범위 밖**: 실시간 동기화(다른 기기의 변경은 다시 불러올 때 반영), 오프라인 저장·충돌 해결, 계정 삭제 UI, 토큰의 OS 키체인 보관, 이메일 가입·비밀번호 재설정.

**이메일·비밀번호 로그인(운영자 발급 계정)**: 로그인 창의 "이메일로 로그인"을 누르면 이메일·비밀번호 입력이 펼쳐진다. 앱에서 가입은 받지 않고, 운영자가 Supabase에서 만든 계정(결제 심사용 계정 등)만 로그인할 수 있다. 실패하면 어느 쪽이 틀렸는지 구분하지 않고 "이메일 또는 비밀번호가 올바르지 않습니다."를 보인다(네트워크 오류는 따로 안내). 응답을 기다리는 사이 취소하면 늦게 성공해도 로그인하지 않고 그 세션을 지운다. 비밀번호는 입력 폼의 상태에만 두고 저장하지 않는다.

### F13. 배포

데스크탑은 서명 없는 macOS DMG로, 웹은 로컬에서 빌드한 `dist-web/`를 Vercel 정적 호스팅으로 배포한다. 환경 변수(`VITE_*`)는 두 경우 모두 로컬 `.env.local`에서 빌드 시 번들에 들어간다(Vercel에 env를 두지 않는다).

**데스크탑 (DMG)**

- `electron-builder`(설정: `electron-builder.yml`). appId `app.trailstudio.desktop`, productName `Trail Studio`, 산출물 `release/`(git 무시), 대상 mac `dmg` — arm64·x64 각각.
- userData(계획 파일·조회 캐시) 폴더는 이름 변경(F23) 전과 같은 `appData/RIDGELINE`으로 고정한다(`src/main/UserDataPath.ts`, `app.whenReady()` 전에 `app.setPath('userData', …)`).
- Developer ID 서명·공증 없음. ad-hoc 서명만 한다(`identity: '-'` — 서명을 아예 빼면 Apple Silicon에서 번들 서명이 깨져 내려받은 앱이 "손상됨"으로 막힌다). 처음 열 때 Gatekeeper 경고는 우클릭 → 열기(또는 시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기)로 허용한다.
- 패키지에는 `out/**`와 `package.json`만 넣는다(소스·tests·docs·dist-web·scripts·supabase·`.env*` 제외). main·preload·renderer는 electron-vite가 번들하므로 런타임 `node_modules`가 필요 없다.
- 앱 아이콘 원본은 `build/Icon.svg`(512 viewBox 능선 아이콘). `scripts/RenderAppIcon.mjs`가 `sips`·`iconutil`로 `build/Icon.png`(1024px)와 `build/Icon.icns`를 만든다(`npm run icon`).
- 명령: `npm run dist:mac` = `electron-vite build` + `electron-builder --mac`.
- 패키지 환경: renderer는 `out/renderer/index.html`을 `loadFile`(패키지된 앱(`app.isPackaged`)은 `ELECTRON_RENDERER_URL` 환경 변수가 있어도 무시해 그 URL을 불러오거나 그 origin을 신뢰하지 않는다), preload는 `out/preload/Preload.cjs`(asar 안 경로), CSP는 meta 태그 + 응답 헤더. main의 서버 설정(`VITE_SUPABASE_*`)은 빌드 시 `import.meta.env`로 정적 치환되므로 패키지에서 `.env*` 파일을 읽지 않는다. 로그인 루프백(`http://127.0.0.1:47821/auth/callback`)은 dev와 같다.

**웹 (Vercel)**

- `src/web/public/vercel.json`이 빌드 시 `dist-web/` 루트로 복사되어, `dist-web/`를 그대로 올리면 적용된다. 응답 헤더: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`(meta로 전달할 수 없는 클릭재킹 방지), `Strict-Transport-Security`. CSP는 빌드가 index.html에 meta로 넣으므로 헤더로 중복하지 않는다. 해시가 붙은 `/assets/*`는 1년 `immutable` 캐시, `/`·`/index.html`·`/about/`·`/about/index.html`은 `no-cache`. `trailingSlash: true`로 `/about` → `/about/`(308 — 확장자 있는 파일 경로는 그대로), `redirects`: 맨 앞에 옛 기본 주소 host(`ridgeline-beige-chi.vercel.app` — `has[].value`는 정규식이라 `ridgeline-beige-chi\\.vercel\\.app`으로 적는다) 조건 규칙 두 개 — `/app/:path(.*)`·`/:path(.*)` → `https://trail-studio.vercel.app/:path`(308, 쿼리 유지 — F23), 그다음 잠깐 앱을 두었던 `/app/:path(.*)` → `/:path`(308 영구, 쿼리 유지 — F21). Vercel은 `trailingSlash`를 `redirects`보다 먼저 적용하고 source를 strict·대소문자 구분으로 해석하므로, `/app`은 `/app/`을 거쳐 `/`로 두 번 넘어간다.
- SPA 라우팅이 없으므로 rewrite는 두지 않는다. 사이트 루트는 앱, 소개 페이지는 `/about/`이며(F21) OAuth 복귀 주소는 앱 페이지(origin + pathname = `<사이트>/`)다. `base: './'`이므로 `/about/index.html`은 `../assets/...`를 쓴다.
- 명령: `npm run deploy:web` = `npm run build:web` + `vercel deploy dist-web --prod`.

**개인정보처리방침 링크**

- 로그인 창 하단에 "개인정보처리방침" 링크를 둔다. 주소는 플랫폼이 `HikeApi.getPrivacyPolicyUrl()`로 주입한다(렌더러에 플랫폼 분기를 두지 않는다).
  - 웹: 현재 페이지 기준 `./Privacy.html`(`dist-web/Privacy.html`).
  - 데스크탑: 선택 환경 변수 `VITE_PUBLIC_SITE_URL`(배포된 웹 주소)이 있으면 `<값>/Privacy.html`, 없거나 잘못되면 null → 링크를 숨긴다.
- 클릭하면 기존 외부 링크 통로(`HikeApi.openExternal` — 데스크탑: 기본 브라우저, 웹: 새 탭)로 연다.
- `buildPrivacyPolicyUrl(siteUrl)`(`src/shared/validation/PublicSiteUrl.ts`, 순수 함수): 앞뒤 공백을 무시하고, `https:`만, 사용자 정보·쿼리·해시가 있으면 null. 경로가 있으면 그 아래(`https://a.app/sub` → `https://a.app/sub/Privacy.html`), 비었거나 문자열이 아니면 null. 결과는 `validateHttpsUrl`(2048자 이하)을 통과해야 한다.

### F14. 구독 결제 (포트원 V2 자동결제)

무료로 쓰되 일부 기능은 구독자(Trail Studio Plus)에게만 연다. 결제는 포트원(PortOne) V2의 카드 자동결제(빌링키)로 연동한다(전환 설계: `docs/PortOneBillingSpec.md`). 결제사(PG)는 포트원 콘솔의 채널로 정하므로 코드는 특정 결제사에 묶이지 않는다. 포트원은 정기 청구를 대신 돌려 주지 않으므로 갱신 청구는 서버(Supabase Edge Function + pg_cron)가 한다.

**요금제**

| 주기 | 금액(부가세 포함) | 주문명 |
|---|---|---|
| 월(`MONTH`) | 4,900원 | `Trail Studio Plus 월 구독` |
| 연(`YEAR`) | 49,000원 | `Trail Studio Plus 연 구독` |

금액의 기준은 서버다. 클라이언트는 표시용으로 같은 값을 갖고, 두 값이 같은지 테스트로 묶는다. 클라이언트가 보낸 금액은 쓰지 않는다(주기만 받는다).

**무료와 구독의 차이**

| 기능 | 무료 | 구독 |
|---|---|---|
| 서버에 저장하는 계획 수 | 3개 | 200개(기존 한도) |
| 가상 등산(플라이스루) | 잠김 | 사용 |
| 내보내기(GPX) | 잠김 | 사용 |
| 기상·일조 분석 | 잠김 | 사용 |

- 계획 수 제한은 서버(`plans` insert 트리거)가 지킨다. 무료 계정이 이미 3개를 넘게 갖고 있으면 지우지 않고 읽기·수정·삭제는 그대로 되며 새 저장만 거부한다(기존 `RIDGELINE_LIMIT_EXCEEDED`).
- 나머지 세 기능은 공개 데이터를 클라이언트에서 계산하는 기능이라 서버가 막을 수 없다. 화면에서 잠그는 것까지만 한다(우회 가능함을 받아들인다).
- 잠긴 기능 자리에는 "Plus 전용" 안내와 구독 버튼을 보여 준다. GPX 가져오기는 무료다.
- 구독 상태를 아직 못 읽었거나 읽기에 실패하면 무료로 본다(잠금). 실패 시 다시 시도 버튼을 준다.

**구독 상태**

`SubscriptionStatus`: `ACTIVE`(정상) · `CANCELED`(해지 예약 — 기간 끝까지 사용) · `PAST_DUE`(갱신 결제 실패, 재시도 중) · `EXPIRED`(끝).

- 구독자 판정(`resolveEntitlement(subscription, nowMs)`): `ACTIVE`이고 `now < currentPeriodEnd + 3시간`(갱신 청구 여유), `CANCELED`이고 `now < currentPeriodEnd`(유예 없음), 또는 `PAST_DUE`이고 `now < currentPeriodEnd + 4일(유예)`. 그 밖(구독 없음·`EXPIRED`·기간 지남)은 무료. 화면의 잠금은 혜택이 끝나는 시각에 다시 판정한다.
- 클라이언트는 혜택이 끝나는 시각에 판정 시각을 맞춰 잠근 뒤 **구독 행을 다시 읽는다**(서버가 갱신했으면 다시 풀리고, 읽지 못하면 잠긴 채 둔다). `ACTIVE`는 그 전에 기간 끝 + 5분에 한 번 더 읽어 갱신된 행을 일찍 반영한다(여전히 낡았으면 유예 끝에 한 번 더 — 그 밖의 반복 요청은 없다). 타이머는 하나만 두고 계정 데이터를 지우면 정리한다(`SubscriptionService`).
- 서버의 같은 판정은 SQL 함수 `public.ridgeline_is_subscriber(uuid)`가 한다(계획 한도 트리거가 쓴다).
- 기간 계산(`computePeriodEnd(anchor, interval, cycleIndex)`): 첫 결제 시각(anchor)에서 `cycleIndex`번째 주기의 끝. KST 달력 기준으로 월/연을 더하고 그 달에 없는 날은 말일로 당긴다. 매번 직전 끝이 아니라 anchor에서 계산해 날짜가 밀리지 않게 한다(1/31 → 2/28 → 3/31).

**결제 흐름 (웹)**

1. 구독 화면에서 주기를 고르고 "구독하기" → `billing-prepare`(주기) 호출 → 서버가 계정의 `customerKey`(없으면 무작위 UUID 생성, 계정당 하나)를 돌려준다.
2. 포트원 브라우저 SDK(`https://cdn.portone.io/v2/browser-sdk.js`)로 `PortOne.requestIssueBillingKey({ storeId, channelKey, billingKeyMethod: 'CARD', issueId, issueName, customer: { customerId: customerKey, email?, fullName? }, redirectUrl, forceRedirect: true })`. `redirectUrl`은 현재 origin + pathname에 `?billing=return&interval=…&customerKey=…`를 붙인 주소이고, 포트원이 결과를 쿼리(`billingKey` 또는 `code`·`message`)로 붙인다. 이동 없이 약속이 resolve 되면 `code`가 있으면 실패, `billingKey`가 있으면 같은 복귀 주소로 직접 이동한다.
3. 돌아오면(`parseBillingCallback`) 주소에서 결제 파라미터(`billing`·`interval`·`billingKey`·`customerKey`·`code`·`message`·`pgCode`·`pgMessage`·`billingIssueToken`·`paymentId`)를 지우고(빌링키가 기록·리퍼러에 남지 않게) `billing-confirm`(billingKey, customerKey, interval) 호출. SDK는 실패에도 `billingKey`를 붙일 수 있으므로 `code`가 있으면 실패로 본다.
4. 서버: `customerKey`가 이 계정 것인지 확인 → 빌링키 조회(`GET /billing-keys/{billingKey}`)로 `ISSUED`·Store ID·`customer.id === customerKey`를 확인(어긋나거나 404면 `CUSTOMER_KEY_MISMATCH`) → 첫 결제(`POST /payments/{orderId}/billing-key`, 상세는 `GET /payments/{orderId}`로 확인) → 성공하면 구독을 `ACTIVE`로, 기간을 anchor 기준 1주기로 기록. 결제가 실패하면 방금 받은 빌링키를 지우고(`DELETE /billing-keys/{billingKey}`) 구독을 만들지 않는다(저장된 이전 빌링키와 같은 값이면 지우지 않는다).
5. 클라이언트는 구독 상태를 다시 읽어 잠금을 푼다. 실패는 사유를 안내한다. 사용자 취소(`USER_CANCELED`)는 오류로 보이지 않게 조용히 닫지만, 포트원은 결제사마다 취소 코드가 달라 아직 알려진 값이 없다 — 지금은 결제 실패로 안내하고, 테스트 채널에서 값을 확인하면 `BillingCallback`의 `USER_CANCEL_CODES`에 더한다.

구독 행이 `ACTIVE`·`PAST_DUE`이거나 기간이 남은 `CANCELED`인 계정의 `billing-prepare`·`billing-confirm`은 `ALREADY_SUBSCRIBED`로 거부한다(이중 결제 방지 — 유예가 지났어도 청구 대상인 동안은 먼저 해지). 구독 없음·`EXPIRED`·기간이 끝난 `CANCELED`만 새로 구독할 수 있고(`canStartSubscription`), 화면의 "구독하기"도 같은 조건일 때만 보인다.

**결제 흐름 (데스크탑)**

데스크탑은 구독 상태를 **읽기만** 하고 `billing-*` 함수를 하나도 부르지 않는다(패키지 앱은 `file://`이라 Origin이 `null`이어서 함수 CORS를 통과할 수 없다 — 결제 게이트웨이를 아예 주입하지 않는다). "구독 관리"는 현재 상태·다음 결제일/종료일을 보여 주고, 구독·해지·재개 버튼 대신 "웹에서 관리"(웹 버전의 구독 화면 `VITE_PUBLIC_SITE_URL` + `?subscribe=1`을 시스템 브라우저로 연다 — 웹에서 같은 계정으로 로그인해 구독·해지·재개)와 "구독 상태 새로 고침"만 둔다. 공개 주소가 없으면 버튼 대신 안내 문구를 보여 준다. 앱은 창이 다시 포커스를 받을 때(직전 읽기에서 30초 이상 지났을 때만)와 "구독 상태 새로 고침" 버튼으로 구독 상태를 다시 읽는다.

웹은 시작 시(세션 확인 전) 주소의 결제 결과와 `subscribe=1`을 읽어 곧바로 지운다. `subscribe=1`은 로그인 리디렉션을 거쳐도 남도록 탭 단위 sessionStorage 표지로 옮기고, 로그인한 뒤 구독 화면을 연다. 결제 결과(빌링키 포함)는 메모리에만 두고 복귀 시점에 로그인된 세션에서 `billing-confirm`을 한 번만 보낸다. 돌아왔을 때 로그인이 풀려 있으면 결과를 즉시 버리고(나중에 다른 계정으로 로그인해 확정되지 않게) 로그인 창에 "로그인한 뒤 구독을 다시 진행해 주세요"를 안내한다. 결제 실패 주소의 `code`는 OAuth `code`보다 먼저 지워 교환을 시도하지 않는다.

**해지·재개**

- `billing-cancel`: `ACTIVE` → `CANCELED`. 기간 끝까지 쓰고 다음 청구를 하지 않는다. `PAST_DUE`에서 해지하면(유예와 관계없이 가능) 바로 `EXPIRED`로 끝내고 빌링키를 지운다 — 화면은 확인 문구("지금 해지하면 바로 구독이 끝나고 Plus 기능이 잠깁니다")와 완료 안내를 따로 둔다.
- `billing-resume`: 기간이 남은 `CANCELED` → `ACTIVE`.
- 환불은 이번 범위 밖이다(운영자가 포트원 콘솔에서 처리).

**갱신 (서버 스케줄러)**

pg_cron이 한 시간마다 `billing-renew`를 부른다(pg_net, Vault에 둔 크론 비밀 값을 헤더로 보냄 — 값이 다르면 401). 함수는 처리 대상(`next_charge_at <= now`인 `ACTIVE`·`PAST_DUE`, 기간이 끝난 `CANCELED`)을 `ridgeline_billing_claim_renewals`로 한 번에 최대 50건 점유해 `decideRenewal`대로 처리한다. 점유는 `for update skip locked`로 고른 행에 이번 실행의 토큰(`renewal_lease`)과 만료 시각(`renewal_lease_until`)을 적는 방식이라, 함수 실행이 끝난 뒤에도 다른 실행이 같은 행을 다시 잡지 않는다(만료되면 다시 잡힌다). 점유 중인 행에는 해지·재개·웹훅의 쓰기를 받지 않고, 처리가 끝나면 `ridgeline_billing_release_renewal`로 점유를 푼다. 첫 결제(`FIRST`) `PENDING`이 있는 계정은 점유하지 않는다(재구독 확정 중인 빌링키를 만료 처리가 지우지 않게).

- `CANCELED`이고 기간 끝남 → `EXPIRED`, 빌링키 삭제.
- `ACTIVE`·`PAST_DUE`이고 청구 시각 도래 → 다음 주기 금액 청구.
  - 성공 → `ACTIVE`, `cycleIndex + 1`, 기간 갱신, 재시도 횟수 0.
  - 실패 → `PAST_DUE`, 재시도 횟수 +1, 다음 청구는 24시간 뒤. 재시도 3회까지 실패하면(총 4번 시도) `EXPIRED`, 빌링키 삭제.
- 중복 청구 방지: 청구 전에 선점 RPC `ridgeline_billing_claim_renewal_payment`가 계정 단위 잠금(`pg_advisory_xact_lock('ridgeline.billing:<user_id>')`, 첫 결제 선점 `ridgeline_billing_claim_first_payment`와 같은 잠금) 안에서 ① 이 실행의 점유 토큰이 그대로인지 ② 그 계정에 `PENDING` 결제가 없는지 ③ 다음 시도 번호(0–9)를 확인하고 `PENDING` 행(`kind = RENEWAL`)을 넣는다. 결과는 `CLAIMED`·`LEASE_LOST`·`PAYMENT_IN_PROGRESS`·`ATTEMPTS_EXHAUSTED`이며 `CLAIMED`일 때만 청구한다. 계정당 `PENDING`은 부분 유일 인덱스(`payments_one_pending_per_user`)로도 하나로 묶인다.
- `PENDING`이 남은 계정은 새 청구·만료 처리를 하지 않는다: 승인 응답을 못 받은 `PENDING`은 다음 실행에서 `orderId`로 결제를 조회해 결과를 반영(`ridgeline_billing_settle_payment`)한 뒤에만 다시 판단한다. 갱신(`RENEWAL`) `PENDING`이 있는 계정은 그 결과 반영에 점유 토큰이 필요해 점유는 하되 새 청구는 선점 단계에서 `PAYMENT_IN_PROGRESS`로 막힌다.
- `orderId`(= 포트원 `paymentId`): `rl` + `<userId UUID의 base36, 25자로 0 채움>` + `<주기 시작 yyyymmdd(KST)>` + `<시도 번호 0–9>` = 36자, 소문자·숫자만(결제사 공통 제한 40자·영숫자 안, DB 제약 6–64자·영숫자·`-`·`_`·`=` 안). 앞 35자가 사용자·날짜마다 같은 길이라 선점 RPC의 `starts_with` 세기가 다른 사용자·날짜와 섞이지 않는다.
- 포트원 결제 호출 제한 시간은 60초(`DEFAULT_PORTONE_TIMEOUT_MS`), 빌링키 조회·결제 조회·빌링키 삭제는 15초(`DEFAULT_PORTONE_LOOKUP_TIMEOUT_MS`). 포트원은 멱등키 헤더가 없고, 같은 `paymentId`(주문번호)는 한 번만 결제되며 다시 보내면 `ALREADY_PAID` → 결제 조회 결과를 쓴다.
- 청구 결과 분류: 결제 조회가 `PAID`이고 금액이 같을 때만 성공. `PG_PROVIDER`(결제사 오류)는 조회해서 `FAILED`면 카드 거절(`CARD_REJECTED`), `PAID`면 성공, 그 밖은 결과 불명. `BILLING_KEY_NOT_FOUND`·`BILLING_KEY_ALREADY_DELETED`와 그 밖의 4xx는 실패 확정. 타임아웃·네트워크·5xx·본문 해석 불가·조회 실패는 결과 불명(`PENDING` 유지). 남은 `PENDING` 조회에서 `READY`·`PAY_PENDING`은 아직 결과 없음(다시 청구하지 않음), `FAILED`·`CANCELLED`는 실패, `PARTIAL_CANCELLED`는 `NEEDS_REVIEW`(`AMOUNT_MISMATCH`).

**웹훅**

`billing-webhook`은 `BillingKey.Deleted`만 처리한다(결제 승인은 요청 안에서 확인하므로 `Transaction.*`는 무시한다). Standard Webhooks 규격으로, `webhook-signature` 헤더의 `v1,` 값 중 하나가 `HMAC-SHA256(웹훅 시크릿(whsec_ 접두사가 있으면 뗀) base64 디코드, "{webhook-id}.{webhook-timestamp}.{본문}")`의 base64와 같고(상수 시간 비교) `webhook-timestamp`(초)가 5분 안일 때만 받는다. 시크릿 형식이 틀리면 401. 해당 빌링키의 구독이 `ACTIVE`·`PAST_DUE`면 다음 청구를 하지 않도록 기간이 남았을 때 `CANCELED`, 기간이 지났으면 `EXPIRED`로 바꾸고(`next_charge_at` 없음) 저장된 빌링키를 지운다. 그 계정에 `PENDING` 결제가 있거나 갱신 점유 중·쓰기 충돌(version 불일치)이면 500을 돌려 포트원의 재전송(최대 5번)을 기다린다. 모르는 이벤트·모르는 빌링키·JSON이 아닌 본문은 200으로 무시한다.

**데이터 (마이그레이션 `0002_Subscription.sql`)**

- `public.subscriptions`(user_id PK, plan_interval, status, anchor_at, cycle_index, current_period_start, current_period_end, next_charge_at, retry_count, card_issuer_code, card_number_masked, version, renewal_lease, renewal_lease_until, updated_at): 본인 행 `select`만(RLS). 쓰기 권한은 `authenticated`에 주지 않는다 — Edge Function이 service_role로만 쓴다(`ridgeline_billing_write_subscription`).
  - `version`: 쓰기마다 +1. 모든 쓰기는 읽은 version을 기대값으로 넘겨 그대로일 때만 반영한다(compare-and-set). 다르면 다시 읽어 판단한다.
  - `renewal_lease`·`renewal_lease_until`: 갱신 스케줄러의 점유 토큰과 만료 시각. 점유는 구독 상태가 아니라 version을 올리지 않는다.
- `public.payments`(id, user_id, order_id unique, kind `FIRST|RENEWAL`, plan_interval, amount, status `PENDING|DONE|FAILED|NEEDS_REVIEW`, payment_key, approved_at, receipt_url, failure_code, created_at, updated_at): 본인 행 `select`만.
  - `kind`·`plan_interval`: 남은 `PENDING`의 결과를 어디에 반영할지(첫 결제면 구독 생성, 갱신이면 다음 주기) 정한다.
  - `NEEDS_REVIEW`: 승인은 났지만 구독에 반영할 수 없는 결제(운영자 확인).
  - `user_id`는 nullable이며 계정 삭제 시 null로 둔다(`on delete set null`, 대금결제 기록 보관). null인 행은 RLS로 누구에게도 보이지 않는다.
  - 계정당 `PENDING`은 하나뿐이다(부분 유일 인덱스 `payments_one_pending_per_user`, `where status = 'PENDING'`).
- `private.billing_customers`(user_id PK, customer_key unique, billing_key): `private` 스키마, `anon`·`authenticated` 권한 없음. 빌링키는 클라이언트에 절대 내려보내지 않는다.
- `plans_row_limit` 트리거: 구독자 200, 아니면 3.
- pg_cron 작업 등록은 비밀 값이 필요해 마이그레이션에 넣지 않고 `docs/ServerSetup.md` 절차로 둔다.

**Edge Function (`supabase/functions/`)**

`billing-prepare`·`billing-confirm`·`billing-cancel`·`billing-resume`(로그인 JWT 필수, 사용자 식별은 검증된 JWT의 `sub`만), `billing-renew`(크론 비밀), `billing-webhook`(서명). 공용 코드는 `supabase/functions/_shared/`에 두고 런타임 중립(Web API만)으로 써서 vitest로 테스트한다: 포트원 REST 클라이언트(`PortOneApiClient`, fetch 주입), 요금·기간·주문번호·갱신 판정, 웹훅 서명 검증, 입력 검증.

- 서버 비밀: `PORTONE_API_SECRET`(V2 API Secret), `PORTONE_STORE_ID`, `PORTONE_WEBHOOK_SECRET`(`whsec_…`), `PORTONE_ALLOW_TEST_CHANNEL`(테스트 단계에서만 `true` — 없으면 테스트 채널 빌링키·결제를 거부, 실결제 전에 지운다), `BILLING_CRON_SECRET`, `ALLOWED_ORIGINS`(CORS 허용 origin 쉼표 목록). Supabase 함수 비밀로만 두며 저장소·클라이언트·로그에 넣지 않는다. 포트원 오류는 정해진 분류 코드만 기록하고 원문 메시지는 쓰지 않는다.
- CORS는 `ALLOWED_ORIGINS`에 있는 origin만 허용한다(웹 origin만 — 데스크탑은 함수를 부르지 않는다). 요청 본문은 4 KB 이하 JSON만 받는다.
- 응답 오류는 `{ code }` 형태의 정해진 코드(`BillingErrorCode` enum)로만 내려보내고 클라이언트가 한글 문구로 바꾼다.

**클라이언트 설정**

- `VITE_PORTONE_STORE_ID`(`store-<uuid>`)·`VITE_PORTONE_CHANNEL_KEY`(`channel-key-<uuid>`). 둘 중 하나라도 없거나 형식이 다르면 구독 화면에 "결제가 아직 준비되지 않았습니다"를 보여 주고 결제를 시작하지 않는다(앱의 다른 기능은 그대로). 비어 있지 않은데 형식이 다르면(예: API Secret을 잘못 넣음) `CloudBuildGuard`가 값 없는 메시지로 build·dev를 실패시킨다.
- CSP(웹): 포트원 SDK가 쓰는 origin만 추가한다 — `script-src`에 `https://cdn.portone.io`, `connect-src`·`frame-src`에 `https://checkout-service.prod.iamport.co`(SDK 스크립트가 준비·상태 요청과 PC iframe 결제창에 쓰는 주소). SDK의 오류 수집(Sentry) 주소는 넣지 않는다. 창 형태(iframe·팝업·이동)는 결제사가 정하므로, 결제사를 정한 뒤 그 결제창이 쓰는 도메인은 실제 결제창으로 확인해 더한다. `form-action 'none'`은 유지한다. 데스크탑 CSP에는 추가하지 않는다. Supabase Functions는 기존 Supabase origin에 포함된다.

**구조**

- `src/shared/billing/`: `PlanInterval`·`SubscriptionStatus`·`PaidFeature`·`BillingErrorCode`(enum, 파일별), `Subscription`(타입), `PlanIntervalGuard`, `BillingPricing`, `Entitlement`(구독자 판정·`canStartSubscription`·해지/재개 가능 여부), `BillingCallback`, `PortOneClientConfig`(Store ID·채널 키 형식 검증), `PortOneCardIssuer`(카드사 enum), `BillingErrorMessage`.
- `src/renderer/cloud/`: `SubscriptionRepository`(구독 행 읽기), `BillingGateway`(Edge Function 호출 포트)와 Supabase 구현(웹만 주입), `SubscriptionService`. `src/renderer/state/SubscriptionStore.ts`.
- `src/renderer/ui/billing/`: `SubscriptionView.tsx`(대화상자 조립)·`SubscriptionManageView.tsx`(해지/재개, 데스크탑은 웹에서 관리)·`SubscriptionFooterView.tsx`(약관 링크), `PaidFeatureLockView.tsx`, `useSubscriptionState.ts`, `usePaidFeature.ts`.
- `src/web/PortOneBillingAdapter.ts`(SDK 지연 로드·`requestIssueBillingKey`), 데스크탑은 웹 구독 화면을 외부 링크로 연다(읽기 전용).
- 공개 페이지 `src/web/public/Terms.html`(이용약관·환불 규정·사업자 정보 — 사업자 정보는 운영자가 채운다), `Privacy.html`에 결제 처리 위탁 추가(지금은 이전 결제대행사 토스페이먼츠 표기 — 결제사가 정해진 뒤 따로 고친다). 구독 화면의 카드 표시는 포트원 카드사 값을 한글 이름으로 바꿔 "결제 신한카드 끝자리 123*"처럼 보이고, 모르는 값은 "카드"로 보인다. 구독 화면에 약관·처리방침 링크와 "매 주기 자동으로 결제됩니다" 고지를 둔다.

**보완 규칙 (리뷰 반영 — 위 본문과 다르면 이 항목이 우선한다)**

- 구독자 판정 유예: `ACTIVE`는 `now < currentPeriodEnd + 3시간`(갱신 청구가 처리될 여유 — 크론이 매시간 돌기 때문에 기간 끝 직후 정상 구독자가 잠기지 않게), `CANCELED`는 유예 없음, `PAST_DUE`는 `now < currentPeriodEnd + 4일`(하루 간격 재시도 3회가 모두 유예 안에서 끝나게). 클라이언트 `Entitlement`·서버 `isSubscriberState`·SQL `ridgeline_is_subscriber`가 같은 값을 쓴다.
- 새 구독 허용 조건은 구독자 판정이 아니라 **행 상태**로 정한다: 구독 행이 `ACTIVE`·`PAST_DUE`이거나 기간이 남은 `CANCELED`이면 `billing-prepare`·`billing-confirm`을 `ALREADY_SUBSCRIBED`로 거부한다(유예가 지났어도 청구 대상인 동안은 재구독 불가 — 먼저 해지). 구독 없음·`EXPIRED`·기간이 끝난 `CANCELED`만 허용한다. 화면의 "구독하기" 노출도 같은 조건이다.
- 해지는 `ACTIVE`·`PAST_DUE`면 유예와 관계없이 할 수 있다. `PAST_DUE` 해지는 바로 끝나므로 화면 문구를 따로 둔다("지금 바로 구독이 끝납니다").
- confirm의 선점은 원자적이어야 한다: `PENDING` 선점과 "새 구독 허용 조건" 확인을 한 트랜잭션(계정 단위 잠금)에서 한다. 탭 두 개에서 서로 다른 빌링키로 확정해도 한 번만 결제된다.
- 구독 행의 모든 쓰기는 읽은 시점의 버전(`version` 열, 쓰기마다 +1)이 그대로일 때만 반영한다(compare-and-set). 버전이 다르면 다시 읽어 판단한다 — 해지·재개·웹훅이 방금 반영된 갱신 결과를 덮어쓰지 않는다. 기존의 강제 덮어쓰기 방식은 없앤다.
- 갱신에서 남은 `PENDING`을 반영할 때는 그 결제의 주기가 현재 구독과 같은지, 승인 금액이 그 결제에 기록한 금액과 같은지 확인한다(현재 요금표와 비교하지 않는다 — 요금을 바꿔 배포해도 처리 중이던 결제는 결제 당시 금액으로 정상 반영한다). 주기가 다르면 같은 주기를 다시 청구하지 않도록 구독을 다음 주기로 넘기고 결제는 `NEEDS_REVIEW`로 둔다. 승인 금액이 다르면 실패로 반영하고 빌링키를 지운 뒤 결제는 `NEEDS_REVIEW`로 둔다.
- 구독에는 이미 반영됐는데 닫히지 않은 `PENDING`(구독 쓰기 뒤 결제 닫기가 실패한 경우)은 다시 반영하지 않고 결제만 닫는다. 다음 청구 시각까지 기다리지 않고 다음 갱신 실행에서 정리한다.
- 첫 결제 `PENDING`이 있는 계정은 갱신·만료 처리 대상으로 점유하지 않는다(재구독 중 새 빌링키가 만료 처리로 지워지지 않게). 만료 처리 직전에도 `PENDING`을 다시 확인한다.
- 결제 상태에 `NEEDS_REVIEW`를 둔다: 승인은 났는데 구독에 반영할 수 없는 결제(금액 불일치, 구독이 이미 끝남·해지됨, 주기 불일치). 자동 환불은 하지 않고 운영자가 확인한다(로그 이벤트 `payment_needs_review`, `docs/ServerSetup.md`에 조회 SQL). 금액이 다른 승인은 실패로 닫지 않는다.
- 웹훅 `BillingKey.Deleted`: 그 계정에 `PENDING` 결제가 있으면 500을 돌려 포트원의 재전송을 기다린다.
- 결제 기록 보존: `payments.user_id`는 계정 삭제 시 지우지 않고 null로 둔다(`on delete set null`) — 전자상거래법상 대금결제 기록 보관. 계정 삭제 절차(빌링키 삭제 포함)는 `docs/ServerSetup.md`에 적는다.
- 데스크탑은 구독 상태를 **읽기만** 한다. 구독·해지·재개는 모두 웹 구독 화면에서 한다(데스크탑의 "구독 관리"는 현재 상태를 보여 주고 "웹에서 관리" 버튼으로 `?subscribe=1` 주소를 연다). 패키지 앱은 `file://`이라 Origin이 `null`이어서 Edge Function을 부를 수 없기 때문이다. 따라서 CORS 허용 목록에는 웹 origin만 넣고, 데스크탑 클라이언트는 `billing-*` 함수를 호출하지 않는다.
- 포트원 호출 제한 시간은 confirm이 Edge Function 실행 한도(150초) 안에 끝나도록 결제 60초, 조회·삭제 15초로 한다(최악 빌링키 조회 15 + 결제 60 + 결제 조회 15 = 90초).
- 기기 계획 가져오기와 계획 한도 안내는 고정 200이 아니라 현재 권한의 한도(무료 3)를 쓴다.
- 결제 확정(`billing-confirm`) 중에는 구독 대화상자를 닫을 수 없다(Esc·배경 클릭·닫기 버튼). 대화상자를 다시 열 때 지난 안내·오류는 지운다.

**범위 밖**: 환불·부분 환불 자동화, 요금제 변경(월↔연)·일할 계산, 쿠폰·무료 체험, 계좌이체 자동결제, 영수증 메일, 결제 수단 변경(해지 후 재구독으로 대신), 앱 내 결제 내역 화면.

**운영 전제(코드 밖)**: 실제 결제를 받으려면 사업자등록·통신판매업 신고, 포트원 가입과 결제사 정기결제 계약 심사, 사이트의 사업자 정보·약관·환불 규정 게시가 필요하다. 계약 전에는 포트원 테스트 채널로만 동작한다.

#### F14-B. 베타 기간 전체 개방 (2026-12-08)

베타 동안에는 로그인한 모든 계정에 구독(Plus) 기능을 무료로 연다. 개방 여부는 DB 설정값 하나로 정하고, 끄면 원래대로 구독자만 쓸 수 있다(앱 배포 없이 전환).

- **설정값**: `public.app_settings` 테이블의 한 행(`id = true` 고정, 행이 하나뿐) 열 `beta_open boolean`(기본 `true`). 마이그레이션 `supabase/migrations/0003_BetaAccess.sql`이 행을 만든다.
  - 읽기: `authenticated`만 `select`(RLS 정책 `using (true)`). `anon`은 읽지 못한다. 쓰기는 클라이언트에 주지 않는다 — 운영자가 SQL Editor에서 `update public.app_settings set beta_open = false, updated_at = now();`로 바꾼다(행을 지우지 않는다 — 마이그레이션 재실행 때 기본값 `true`로 다시 열린다).
  - 판정 함수 `public.ridgeline_is_beta_open()`: 행이 없거나 값이 `null`이면 `false`(닫힘). `stable`, `security invoker`, `search_path = ''`.
- **서버 강제(계획 수 한도)**: `ridgeline_enforce_plan_limit`의 한도를 `구독자 또는 베타 개방이면 200, 아니면 3`으로 바꾼다(0003에서 함수를 다시 정의). 0002를 다시 실행하면 이 함수가 베타 이전 정의로 돌아가므로 0003도 다시 실행한다. 베타를 끈 뒤 3개를 넘게 가진 무료 계정은 기존 계획을 읽기·수정·삭제할 수 있고 새로 추가만 막힌다(기존 동작과 같음).
- **클라이언트 판정**: `Entitlement`에 `isBetaOpen: boolean`을 둔다.
  - `resolveEntitlement(subscription, nowMs, isBetaOpen)`: 베타가 열려 있으면 구독이 없어도 `planLimit`은 `SUBSCRIBER_PLAN_LIMIT`(200)이고 `isBetaOpen: true`다. `isSubscriber`와 `accessUntilMs`는 실제 구독 행 기준 그대로 둔다(구독 배지·구독 관리 화면은 실제 구독 상태를 보여 준다).
  - `canUseFeature`: `isSubscriber || isBetaOpen`이면 모든 유료 기능을 쓸 수 있다.
  - 구독 상태를 읽지 못했거나(ERROR) 아직 읽지 않았으면 지금처럼 무료(베타도 닫힘으로 본다)다. 로그아웃 상태도 지금처럼 잠김(로그인 유도).
- **읽기**: 구독 행을 읽을 때(`SubscriptionService`의 읽기) 베타 설정도 함께 읽어 `SubscriptionStore`에 `isBetaOpen`으로 둔다. 설정 읽기만 실패하면 구독 읽기는 성공으로 두고 베타는 닫힘(`false`)으로 본다(실패하면 잠그는 기존 원칙). 단 인증 만료(`AUTH_EXPIRED`)는 예외로, 구독 읽기 실패처럼 보고해 로그아웃시킨다. 창 포커스 새로 고침·혜택 끝 다시 읽기 때도 같이 다시 읽으므로, DB에서 끄면 다음 읽기 때 잠긴다.
- **화면**: 베타가 열려 있으면 구독 대화상자(웹·데스크탑)와 모바일 설정의 구독 항목에 "베타 기간에는 모든 Plus 기능을 무료로 쓸 수 있습니다" 안내를 보인다. 구독하기·해지·재개 흐름은 그대로 둔다(원하는 사람은 구독할 수 있다). 유료 기능 잠금 표시(`PaidFeatureLockView`)는 `canUseFeature`를 따르므로 따로 바꾸지 않는다.
- **테스트**: `resolveEntitlement`·`canUseFeature`의 베타 조합(구독 없음+베타, 만료+베타, 구독자+베타 닫힘 등), 스토어 셀렉터(READY일 때만 베타 반영), 베타 설정 읽기(행 없음·`null`·오류 → `false`), 0003 SQL 정적 검사(한도 식에 베타 함수 포함, `authenticated` select만, `anon` 권한 없음, `security definer` 아님), 베타 읽기 `AUTH_EXPIRED` 재전파(로그아웃 보고)와 읽는 중 계정이 바뀌면 결과를 버리는지, 기기 계획 가져오기에서 베타 사용자가 한도에 걸려도 무료 한도 안내를 띄우지 않는지.

### F15. 배경 지도 (일반 지도·지명)

위성영상만으로는 지명과 위치를 확인하기 어려워, 배경을 **일반 지도**(도로·수계·행정 경계·지명)로 바꿀 수 있게 하고 위성영상 위에도 지명을 겹쳐 보여 준다.

**판단**

- "배경 전환"과 "위성 위 지명 겹치기"를 둘 다 제공한다. 벡터 타일 하나로 두 가지가 되고(면·선 레이어 = 일반 지도, 글자 레이어 = 지명), 위성영상을 보면서도 지명을 읽을 수 있어야 요청("지명이나 위치 확인이 어렵다")이 기본 화면에서 풀리기 때문이다.
- 타일 출처는 **OpenFreeMap 공개 인스턴스**(`tiles.openfreemap.org`, OpenMapTiles 스키마 벡터 타일)다. 2026-12-03 공식 문서(openfreemap.org 첫 화면·이용 약관·빠른 시작)로 확인한 내용: 가입·API 키 없음, 상업 이용 허용, 지도 조회·요청 수 제한 없음, **출처 표기 필수**(MapLibre 기본 표기를 끄는 앱은 직접 넣어야 하며 필수 부분은 "© OpenMapTiles"와 "OpenStreetMap" 표기 — "OpenFreeMap"은 선택), SLA 없음·예고 없이 중단될 수 있음, 자동 수집 금지(오프라인 내려받기는 건당 3,000타일·50 MB 이하만). 이 앱은 화면에 보이는 타일만 요청하고 오프라인 저장을 하지 않는다.
- OpenStreetMap 표준 래스터 타일(`tile.openstreetmap.org`)은 쓰지 않는다. 같은 날 확인한 타일 이용 정책이 SLA 없음·예고 없는 차단 가능·상업 서비스의 접근 철회 가능성을 명시하고, 데스크탑은 앱 전용 User-Agent가 필요하며, 밝은 래스터라 다크 모드 전용 화면과 맞지 않는다. 벡터 타일은 앱 팔레트로 직접 칠할 수 있다.
- 확인하지 못한 것: TileJSON 주소 `https://tiles.openfreemap.org/planet`은 위 세 문서에 적혀 있지 않다(OpenFreeMap이 배포하는 공식 스타일 JSON이 쓰는 주소이고 응답·CORS `*`는 직접 확인). 서비스가 중단되면 일반 지도·지명이 비고 나머지 기능은 그대로 동작한다.

**동작**

- 배경 지도 종류(`BaseMapId`): `satellite`(위성영상, 기본값) / `standard`(일반 지도). 레이어 패널 맨 위 "배경 지도" 행에서 고른다(두 칸 선택 버튼, `role="radiogroup"`). 기존 "위성영상" 토글(`LayerId.SATELLITE`, 저장 키 `satellite` 유지)은 "배경 지도" 표시 여부가 된다 — 끄면 어느 배경이든 숨기고 어두운 단색 위에 음영·등산로 등 다른 레이어만 남는다(지명은 자기 토글을 따른다). 배경 표시 행의 라벨은 "배경 지도 표시"다.
- **일반 지도**: 다크 팔레트로 칠한 땅·수면·숲·공원·주거지·건물(줌 14 이상)·하천·도로(등급별 굵기, 고속/간선·보조간선·이면도로·소로(보행자 도로 포함))·철도·행정 경계. 원격 스타일 JSON·스프라이트는 쓰지 않고 코드로 정의한다(`BaseMapLayers.ts`).
- **지명·도로명**(`LayerId.PLACE_LABELS`, 저장 키 `place-labels`, 기본 켜짐): 시·구·읍면동·마을·섬 이름(OpenMapTiles `place`의 country·state·province·city·town·village·suburb·quarter·neighbourhood·hamlet·isolated_dwelling·borough·island — 스키마에 군(county) 분류는 없어 군 이름은 군청 소재지 읍 이름으로만 보인다), 도로명, 하천·호수 이름, 봉우리 이름(산을 고르면 앱의 봉우리 POI 이름과 같은 자리에 겹칠 수 있고, 겹치면 위에 있는 POI 라벨이 우선한다). 두 배경 모두에 겹친다(위성영상 위에서도 보임). 글자는 `name:ko`가 있으면 그것을, 없으면 현지 이름(`name`)을 쓴다 — 국내는 한글로 나온다. 한글 글리프는 기존처럼 MapLibre가 로컬 폰트로 그린다. 밝은 글자 + 어두운 테두리로 두 배경에서 모두 읽힌다. 앱이 그리는 POI·사진 심볼보다 아래에 둔다.
- 표시 판정은 순수 함수 `resolveBaseMapVisibility({ baseMap, isBaseMapOn, isPlaceLabelsOn })` → `{ isSatelliteVisible, isStandardVisible, isPlaceLabelsVisible }` 하나로 한다(위성 = 배경 켜짐 + satellite, 일반 = 배경 켜짐 + standard, 지명 = 토글 그대로). 스타일의 일반 지도 레이어는 처음에 숨김(`visibility: none`)으로 만들어 위성 배경에서는 면·선 타일을 그리지 않는다.
- 3D 지형·음영기복·하늘과 함께 쓴다(벡터 레이어도 지형 위에 드레이프된다). 가상 등산 중에도 고른 배경이 유지된다. 시간대 조명의 위성영상 밝기·채도 보정은 위성 레이어에만 적용되고, 일반 지도에서는 하늘·음영기복·입체 광원만 바뀐다. 나무 식생 판정은 배경과 관계없이 위성 타일을 직접 샘플링한다(기존 그대로).
- **설정 저장**: 배경 종류를 `user_settings.data.baseMap`(문자열)으로 저장·복원한다. 형식 버전은 1 그대로(필드 추가). 알 수 없는 값·문자열 아닌 값·필드 없음(이전에 저장된 설정)은 기본값 `satellite`. 이 기능 이전 버전의 앱이 같은 계정으로 설정을 저장하면 `baseMap` 필드가 빠져 다음에 불러올 때 위성영상으로 돌아간다(감수). 저장·불러오기 규칙(디바운스, 불러오는 동안의 변경 보존, 로그아웃 시 기본값 복귀)은 F12 설정과 같고, `LayerStore`의 `baseMap`·`setBaseMap`이 대상이다.
- **출처 표기**: 상태바의 데이터 출처에 "OpenFreeMap © OpenMapTiles"를 더한다("© OpenStreetMap contributors"는 이미 있음). 배경 종류와 관계없이 항상 보인다(지명 레이어가 같은 타일을 쓰므로). 레이어 패널의 출처 열에도 "OpenFreeMap"을 적는다. 상태바의 배경 소스 점(라벨 "배경")은 고른 배경의 소스(위성 타일 또는 벡터 타일) 적재 상태를 보여 준다.
- **CSP**: 데스크탑·웹 모두 `connect-src`에 `https://tiles.openfreemap.org` 하나만 더한다(TileJSON·벡터 타일은 fetch로 받는다). `img-src`는 바꾸지 않는다. 글리프는 기존 `demotiles.maplibre.org`를 그대로 쓴다.

**구조**

- `src/renderer/model/BaseMapId.ts`(enum), `src/renderer/util/BaseMapVisibility.ts`(표시 판정, 선택 버튼 방향키 이동 `getNextBaseMapId(current, step)`), `src/renderer/map/BaseMapLayers.ts`(벡터 소스·일반 지도 레이어·지명 레이어·레이어 id 묶음·출처 문구), `MapSourceId.BASE_MAP`, `MapLayerId`의 `STANDARD_*`·`LABEL_*`.
- `SettingsCodec`: `UserSettings.baseMap`, `decodeSettings(raw, knownLayerIds, defaults, knownBaseMapIds)`.
- UI: `src/renderer/ui/explore/BaseMapSwitchView.tsx`.

**범위 밖**: 등고선, 일반 지도의 밝은(라이트) 테마, 지도 위 아이콘(스프라이트), 오프라인 타일.

### F16. 데이터 출처 표기 (링크)

상태바 오른쪽의 출처 문구를 **항목별 링크**로 바꾼다. 제공처가 요구하는 표기 조건(2026-12-03 공식 문서 확인)을 맞추기 위해서다.

- OpenStreetMap: "OpenStreetMap" 표기를 저작권 페이지(`https://www.openstreetmap.org/copyright`)로 잇고, 데이터가 ODbL임을 밝혀야 한다.
- Open-Meteo: 데이터가 보이는 곳 가까이에 `open-meteo.com` 링크("Weather data by Open-Meteo.com").
- AWS Terrain Tiles: 지역별 원 출처가 달라 원 출처 목록 문서로 잇는다.
- OpenFreeMap: "© OpenMapTiles" 표기와 링크(OpenFreeMap 표기는 선택이지만 함께 둔다).

**항목 (이 순서로 표시 — 필수 조건이 엄격한 것부터)**

| 키 | 표시 문구 | 링크 |
| --- | --- | --- |
| `OPEN_STREET_MAP` | `© OpenStreetMap contributors (ODbL)` | `https://www.openstreetmap.org/copyright` |
| `OPEN_METEO` | `Weather data by Open-Meteo.com` | `https://open-meteo.com/` |
| `OPEN_MAP_TILES` | `© OpenMapTiles` | `https://www.openmaptiles.org/` |
| `OPEN_FREE_MAP` | `OpenFreeMap` | `https://openfreemap.org/` |
| `SATELLITE` | `© Esri, Maxar, Earthstar Geographics` | `https://www.esri.com/en-us/legal/terms/data-attributions` |
| `TERRAIN` | `Mapzen / AWS Terrain Tiles` | `https://github.com/tilezen/joerd/blob/master/docs/attribution.md` |
| `WIKIMEDIA_COMMONS` | `Wikimedia Commons` | `https://commons.wikimedia.org/` |
| `KFS_FOREST_TRIP` | `산림청 숲나들e — 동서트레일` | `https://www.foresttrip.go.kr/` (F19) |

**동작**

- 각 항목은 버튼이고, 누르면 기존 외부 링크 통로(`HikeApi.openExternal` — 데스크탑: 기본 브라우저, 웹: 새 탭)로 연다. 실패는 조용히 무시한다(상태바에 오류를 띄우지 않는다).
- 버튼의 접근성 이름은 `<표시 문구> — 출처 페이지 열기`. 항목 사이는 `·`로 구분하고 구분 기호는 보조 기술에서 숨긴다.
- 폭이 좁아 넘치면 뒤쪽부터 잘린다(말줄임 유지). 그래서 필수 조건이 엄격한 항목을 앞에 둔다. 묶음의 `title`에는 전체 문구를 한 줄로 넣는다.
- 말줄임은 **항목 단위**다(버튼은 중간에서 잘리지 않고 넘친 항목이 통째로 숨는다).
- 잘려서 안 보이는 항목도 키보드로 닿을 수 있어야 한다: 항목이 포커스를 받으면 묶음을 가로로 스크롤해 그 항목을 보이게 하고(`scrollIntoView({ inline: 'nearest', block: 'nearest' })`), 포커스가 묶음 밖으로 나가면 처음 위치(`scrollLeft = 0`)로 되돌린다. 훅의 `handleFocus(event)`·`handleBlur(event)`가 맡는다.
- 모든 링크는 `validateHttpsUrl`을 통과하는 고정 상수다(사용자 입력·서버 값 아님).
- 지도 소스의 `attribution` 값(`SATELLITE_ATTRIBUTION`, `DEM_ATTRIBUTION`, `BASE_MAP_ATTRIBUTION`)은 그대로 두고, 상태바 문구와 어긋나지 않게 테스트로 묶는다.

**구조**

- `src/renderer/model/DataAttributionKey.ts`(enum), `src/renderer/model/DataAttribution.ts`(`DataAttribution` 인터페이스 `{ key, label, url }`, 목록 `DATA_ATTRIBUTIONS`, `formatDataAttributionSummary()` — 전체 문구 한 줄, `formatDataAttributionActionLabel(attribution)` — 접근성 이름).
- UI: `src/renderer/ui/shell/DataAttributionView.tsx`(목록 렌더링), `src/renderer/ui/shell/useDataAttributionState.ts`(`handleOpen(attribution)`), `StatusBarView`는 조립만 한다. 스타일은 `Shell.css`.

**범위 밖**: 제공처 교체(Open-Meteo 유료 플랜·Overpass 유료 제공처·위성영상), 지역별 DEM 원 출처를 화면에 개별 표기, 별도 "출처" 대화상자.

### F17. 국내 등산로 자체 데이터 (OSM 추출본 + 산림청)

공용 Overpass 서버(`overpass-api.de` 등)는 상업 앱의 이용을 허용하지 않는다. 국내 등산로·POI는 **미리 만든 정적 타일**을 앱이 직접 받는다. 타일은 OSM 한국 추출본을 바탕으로 하고, OSM에 없는 길을 산림청 등산로로 채운다. 국외(타일 범위 밖)는 지금처럼 Overpass를 쓴다. 건물 입체화(F9)는 이번 범위가 아니다(계속 Overpass).

**원천 데이터 (저장소에 넣지 않는다. 사람이 내려받는다)**

| 원천 | 받는 곳 | 조건 |
| --- | --- | --- |
| OSM 한국 추출본 | Geofabrik `https://download.geofabrik.de/asia/south-korea-latest.osm.pbf` | ODbL. 출처 표기, 파생 DB는 ODbL로 공개 |
| 산림청 등산로 | 산림청 등산로 정보 "전체" 묶음 `mountain.zip` (공공데이터포털 3034022 "산림청_등산로(산림문화·휴양정보)") — 내려받을 때 약관 동의가 필요하다 | 이용허락범위 제한 없음. 자료 기준일 2016-12-31 |

- 산림청 묶음: 바깥 zip 안에 산마다 `<산코드>.zip`(SHP), `<산코드>_geojson.zip`, `<산코드>_gpx.zip`가 있다. **`_geojson.zip`만 읽는다.** 그 안에 Esri JSON 2개가 있고 `geometryType`으로 구분한다(`esriGeometryPolyline` = 등산로 구간, `esriGeometryPoint` = 산악안전지점). 안쪽 파일 이름은 CP949라 이름에 기대지 않는다.
- 좌표계: `spatialReference.wkid === 4326`이거나 WKT가 `GEOGCS`로 시작하면 경위도(x=경도, y=위도). 그 밖에는 ITRF2000 TM 중부원점(GRS80, 원점 위도 38°, 중앙 자오선 127°, 가산 동 200000 m·북 600000 m, 축척 1)으로 보고 경위도로 바꾼다. 변환 결과가 위도 32–39.5°, 경도 124–132° 밖이면 그 구간·지점은 버린다.
- 구간 속성: `MNTN_CODE`(산 코드), `PMNTN_SN`(구간 번호), `PMNTN_NM`(구간 이름, 공백이면 없음). 지점 속성: `MNTN_CODE`, `PMNTN_SPOT`(지점 번호), `MANAGE_SP2`(관리 분류 — 앞뒤 공백 제거, 비면 없음), `DETAIL_SPO`(세부 — 쉼표로 나누고 앞뒤 공백 제거, 빈 항목 제외).
- 읽은 결과(`readKfsArchive(bytes)`): `KfsSegment { mountainCode, serial, name?, paths: GeoPoint[][] }`(피처 하나 = 구간 하나, path마다 점 목록), `KfsSpot { mountainCode, serial, category?, details: string[], point }`. 변환에 실패한 점이 하나라도 있는 path는 버린다.

**생성 (개발용 스크립트)**

`npm run trail-tiles -- --osm <pbf 경로> --kfs <mountain.zip 경로> --out data/trail-tiles` — `data/`는 gitignore. 결과는 `data/trail-tiles/v1/manifest.json`과 칸별 `data/trail-tiles/v1/<칸 키>.json`이다. 읽기·합치기가 끝나고 쓰기 직전에 `v1/` 안의 이전 `.json`을 지운다(중간에 실패하면 이전 타일이 남는다). 매니페스트는 맨 마지막에 쓴다. 끝나면 칸 수·등산로 수(OSM/산림청)·POI 수·전체 크기·가장 큰 칸, OSM 노드에 잇지 못한 산림청 조각 끝점 수를 출력한다.

1. **OSM 등산로·POI**: pbf에서 way `highway` ∈ {path, footway, track, steps}와 그 노드 좌표, POI 노드(기존 Overpass 질의와 같은 태그 조건)를 읽는다. 읽은 원소를 Overpass `out geom` 모양(`{ type, id, nodes, geometry: [{lat, lon}], tags }` / `{ type: 'node', id, lat, lon, tags }`)으로 만들어 **기존 `parseOverpassResponse`로 변환한다** — 접근 제한·이름·sac_scale·고도 규칙이 Overpass 경로와 똑같다.
2. **산림청 구간 → 등산로** (`mergeKfsIntoOsm`):
   - 먼저 산림청 조각 끝점 합치기(아래)를 원래 구간 끝점에 적용한 뒤, 선분마다 `ceil(길이 / 10 m)`등분해 점을 끼워 넣는다(원래 꼭짓점은 유지).
   - 각 점이 OSM 등산로 선분에서 20 m 안이면 "덮임"이다. 덮이지 않은 점이 이어진 구간만 남긴다. 남길 때 앞뒤로 이웃한 덮인 점 하나씩을 포함해 OSM 길에 닿게 한다. 그렇게 만든 조각의 길이가 50 m 미만이면 버린다.
   - 조각 끝점(처음·마지막 점)이 OSM 등산로 노드 25 m 안이면 가장 가까운 그 노드로 바꾼다(좌표와 노드 id 모두 — 경로 탐색에서 OSM 길과 이어진다).
   - 산림청 구간끼리는 path 끝점(처음·마지막 점)이 3 m 안이면 같은 점으로 합친다(입력 순서상 먼저 나온 끝점 좌표로 통일).
   - 등산로 필드: `id` = `kfs/<MNTN_CODE>/<PMNTN_SN>/<조각 순번 0부터>`(한 피처에 path가 여러 개면 path 순서대로 순번을 잇는다), `kind` = `path`, `name` = 구간 이름(있을 때), `sacScale` 없음. OSM 노드로 바꾸지 않은 점의 노드 id는 좌표에서 만든다: `kfs:<위도 소수 6자리>,<경도 소수 6자리>` (`deriveKfsNodeId`). 같은 좌표면 같은 id라 교차점이 된다.
3. **산림청 지점 → POI**: 분류 규칙(위에서부터 먼저 맞는 것) — `DETAIL_SPO`의 항목 중 `대피소`가 있으면 대피소(`shelter`), `MANAGE_SP2`가 `음수대`이거나 항목 중 `약수터`·`샘터`가 있으면 샘(`spring`), `MANAGE_SP2`가 `조망점`이면 전망(`viewpoint`), 항목 중 `주차장`이 있으면 주차장(`parking`). 나머지는 버린다. 같은 종류의 OSM POI가 100 m 안에 있으면 버린다. `id` = `kfs-spot/<MNTN_CODE>/<PMNTN_SPOT>`, 이름·고도 없음.
4. **타일로 나누기** (`buildTrailTiles`): 0.1° 격자. 칸 키는 `<floor(경도×10)>_<floor(위도×10)>`(`toTrailTileCellKey`). 칸은 소수 6자리로 반올림한 좌표(타일에 저장되는 좌표)로 정한다. 등산로는 각 선분이 지나는 칸 **모두**에 넣는다 — 선분마다 격자를 정확히 순회해(Amanatides–Woo 방식) 꼭짓점 없이 모서리만 스치는 칸도 빠지지 않게 한다. POI는 좌표가 있는 칸에 넣는다. 등산로나 POI가 하나라도 있는 칸만 파일을 만든다.
5. **매니페스트**: `{ version: 1, builtAt: ISO 시각, osmTimestamp: pbf 헤더의 복제 시각(ISO) 또는 null, kfsReferenceDate: '2016-12-31', license: 'ODbL-1.0', attribution: '© OpenStreetMap contributors, 산림청', coverage: { south: 33, west: 124.5, north: 38.7, east: 132 }, cells: [칸 키, 정렬] }`.

**타일 형식 v1 (`TrailTileFormat`)**

```
{ "v": 1, "b": "<builtAt>",
  "t": [ { "i": "way/123" | "kfs/…", "k": "path", "n"?: "이름", "s"?: "hiking", "c": [경도, 위도, 경도, 위도, …], "d": [노드 id, …] } ],
  "p": [ { "i": "node/9" | "kfs-spot/…", "k": "peak", "n"?: "이름", "e"?: 고도, "c": [경도, 위도] } ] }
```

- `b`는 그 타일을 만든 빌드의 `builtAt`(매니페스트와 같은 값, 빈 문자열 불가)이다.
- 좌표는 소수 6자리로 반올림한다. `d`는 `c`의 점 수와 같다. `d`의 양의 정수는 OSM 노드 id, `0`은 "좌표에서 만든다"(`deriveKfsNodeId`)이다.
- `encodeTrailTile({ trails, pois, builtAt })` / `decodeTrailTile(json)` → `{ trails, pois, builtAt }`. 디코더는 형식이 하나라도 틀리면(버전, 배열, 종류 enum, 점 2개 미만, `c`·`d` 길이 불일치, 범위 밖 좌표, 음수·소수 노드 id) 타일 전체를 잘못된 것으로 보고 던진다.
- 디코딩 결과는 기존 `Trail`·`Poi` 모델 그대로다(`nodeIds`는 문자열).

**앱 조회 (`TrailTileService`)**

- 기준 주소: 데스크탑은 `buildTrailTileBaseUrl(VITE_PUBLIC_SITE_URL)` = `<공개 웹 주소>/trail-tiles/v1/`(공개 웹 주소 검증 규칙을 그대로 따라 https가 아니거나 비면 null, `registerIpcHandlers` 호출 시 읽는다). 웹은 `resolvePageTrailTileBaseUrl(location.href)` = 현재 페이지 기준 `./trail-tiles/v1/`(처리방침 링크와 같은 규칙, `createWebHikeApi` 호출 시 읽고 `window`가 없으면 null). 기준 주소가 null이면 지금처럼 Overpass만 쓴다.
- 요청 영역(검증·반올림된 영역)의 **중심**이 고정 범위 `TRAIL_TILE_COVERAGE` 밖이면 매니페스트를 받지 않고 바로 Overpass로 조회한다(기존 `OverpassService`, 캐시 7일). 그래서 타일 서버가 죽어도 국외 조회는 된다.
- 범위 안이면: 영역과 겹치는 칸 키 목록(`listTrailTileCellKeys(bounds)`, 남→북·서→동 순) 중 매니페스트 `cells`에 있는 칸만 받는다. 없는 칸은 빈 칸이다(요청하지 않는다).
- 합치기: 등산로·POI는 id로 중복을 없앤다(먼저 나온 것). 등산로는 점들의 경계 상자가 영역과 겹치는 것만, POI는 영역 안(경계 포함)만 남긴다. 결과는 `TrailNetwork { bounds: 반올림 영역, trails, pois, fetchedAt }`.
- 캐시: 매니페스트 1일(`trail-tiles:v1:manifest`), 칸 7일(`trail-tiles:v1:<builtAt>:<칸 키>`, 받은 JSON 그대로 저장). 같은 영역의 동시 요청은 하나로 합친다. 요청 타임아웃 20초.
- 실패: 매니페스트·칸 요청 실패, 형식 오류는 기존과 같은 문구(`등산로 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.`)로 던진다. 실패했다고 Overpass로 넘어가지 않는다. 던지는 오류의 `cause`에 원래 오류를 남긴다.
- 재배포 대응: 받은 칸의 `b`가 매니페스트 `builtAt`과 다르거나, 칸 요청·디코딩이 실패하면 매니페스트를 **캐시를 건너뛰고** 다시 받아(캐시도 갱신) 칸 목록을 다시 정하고 칸을 다시 받는다. 이 재시도는 조회마다 한 번뿐이고, 그래도 실패하면 위 문구로 던진다. `b`가 다른 칸은 캐시에 쓰지 않는다. 매니페스트 요청 자체가 실패하면 재시도하지 않는다.
- 매니페스트의 `coverage`는 기록용이다. 앱은 고정값 `TRAIL_TILE_COVERAGE`로 판정하므로 범위를 바꾸려면 앱을 새로 배포해야 한다.
- 알려진 한계: `TRAIL_TILE_COVERAGE` 상자 안이지만 추출본에 없는 지역(대마도 등)은 빈 결과다.

**호스팅·배포**

- 웹 정적 호스팅(Vercel)이 `dist-web/trail-tiles/v1/`을 함께 서빙한다. 웹은 같은 origin이라 CSP를 바꾸지 않는다. 데스크탑은 main 프로세스가 받으므로 CSP와 무관하다.
- `vite.web.config.ts` 플러그인: dev 서버는 `/trail-tiles/v1/*`를 `data/trail-tiles/v1/`에서 서빙하고(경로 해석은 `resolveTrailTileRequest(url)` → 접두사가 아니면 `{ handled: false }`, 맞으면 `{ handled: true, fileName }` — 파일 이름이 `^[A-Za-z0-9_.-]+\.json$`가 아니면 `fileName: null`로 404, 쿼리는 무시), build는 끝날 때 `data/trail-tiles/v1/`이 있으면 `dist-web/trail-tiles/v1/`로 복사한다(없으면 경고만).
- `npm run deploy:web`은 build 뒤 `dist-web/trail-tiles/v1/`을 검사해(`listTrailTileProblems(dir)` → 문제 목록, `scripts/trail-tiles/TrailTileDirectoryCheck.ts`) 매니페스트가 없거나 형식이 틀리거나 매니페스트의 칸 파일이 하나라도 없으면 배포하지 않고 멈춘다. 빠진 칸은 한 문제 항목에 적는다(처음 20개 키와 나머지 개수).
- 갱신: 월 1회 정도 추출본을 새로 받아 스크립트를 다시 돌리고 웹을 재배포한다. 매니페스트 `builtAt`이 바뀌면 앱 캐시도 새 칸을 받는다(매니페스트 캐시 1일 이내 반영).

**출처·개인정보**

- F16 목록에 `KOREA_FOREST_SERVICE`(`산림청 등산로 정보` → `https://www.data.go.kr/data/3034022/fileData.do`)를 `OPEN_STREET_MAP` 바로 뒤에 더한다.
- 개인정보처리방침: 국내 등산로는 서비스의 웹 서버에서, 국외 등산로와 건물은 OpenStreetMap(Overpass)에서 받는다고 고친다.

**구조**

- `src/shared/domain/trailtile/TrailTileFormat.ts`(형식·칸 키·인코더·디코더·`deriveKfsNodeId`), `TrailTileManifest.ts`(인터페이스·`isTrailTileManifest`).
- `src/shared/service/TrailTileService.ts`. `HikeDataPorts.trailTileBaseUrl?: string | null` — 값이 있으면 `fetchTrailNetwork`가 이 서비스를 쓴다(범위 밖은 Overpass 서비스에 넘긴다).
- `src/shared/validation/PublicSiteUrl.ts`의 `buildTrailTileBaseUrl(siteUrl)`, `resolvePageTrailTileBaseUrl(pageUrl)`.
- 생성 결과 합치기: `mergeKfsIntoOsm({ osm: { trails, pois }, kfs: { segments, spots } })` → `{ trails, pois, stats: { unsnappedEndpoints } }`(OSM 것을 그대로 앞에, 산림청 것을 뒤에. `unsnappedEndpoints`는 OSM 노드에 잇지 못한 산림청 조각 끝점 수). `buildTrailTiles({ trails, pois, builtAt, osmTimestamp })` → `{ manifest, tiles: Map<칸 키, 인코딩된 타일> }`. `convertKfsPoint(x, y, spatialReference)` → `GeoPoint | null`.
- 생성 스크립트: `scripts/trail-tiles/`(`BuildTrailTiles.ts` 진입점, `OsmReader.ts`, `KfsReader.ts`, `KfsCoordinate.ts`, `KfsMerge.ts`, `SpatialGrid.ts`, `TrailTileBuilder.ts`), `tsx`로 실행(힙 8 GB). 웹 플러그인 `TrailTilesVitePlugin.ts`, 배포 전 타일 폴더 검사 `CheckTrailTiles.ts`(검사 로직 `TrailTileDirectoryCheck.ts`의 `listTrailTileProblems`). 개발 의존성: `tsx`, `proj4`, `fflate`, `osm-pbf-parser-node`.

**범위 밖**: 건물(F9) Overpass 교체, 국외 데이터, 산림청 소요 시간·난이도 속성 활용(난이도는 98%가 "쉬움"이라 쓰지 않는다), 칸 파일 사전 압축, 자동 갱신.

### F18. 국내 산 목록 확장 (산림청 산 + 큐레이션)

F1의 큐레이션 명산 32개에 산림청 등산로 자료에 있는 산(약 2,900개)을 합쳐 하나의 산 목록으로 보여 준다. 목록은 **미리 만든 JSON을 앱에 묶어** 배포한다(오프라인에서도 검색 가능, 데스크탑·웹·모바일이 같은 파일을 쓴다).

**원천**: F17과 같은 산림청 `mountain.zip`(산마다 `_geojson.zip`), F17이 만든 등산로 타일 `data/trail-tiles/v1/`(OSM 봉우리 POI), AWS Terrain Tiles(Terrarium PNG, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` — 앱 3D 지형과 같은 DEM, 출처 표기는 기존 TERRAIN 항목).

**생성 (개발용 스크립트)**

`npm run mountain-catalog -- --kfs <mountain.zip> --tiles data/trail-tiles/v1 --dem-cache data/dem-cache --out src/shared/data/KfsMountainCatalog.json`. 결과 JSON은 **저장소에 커밋한다**(원천은 커밋하지 않는다). 끝나면 산 수, 정상 결정 방식별 수(OSM 봉우리/산림청 정상 지점/최고 꼭짓점), 큐레이션과 겹쳐 뺀 수, 산림청끼리 겹쳐 뺀 수, 받은 DEM 타일 수를 출력한다.

1. **산 읽기**: `_geojson.zip`마다(= 산 하나) 산 코드(`MNTN_CODE`, 없으면 파일 이름 앞부분), 산 이름(`MNTN_NM`, 앞뒤 공백 제거 — 비면 그 산은 버린다), 등산로 구간 점들, 산악안전지점 중 `MANAGE_SP2` 또는 `DETAIL_SPO` 항목에 `정상`이 있는 지점을 모은다(F17 `readKfsArchive`를 산 이름까지 읽도록 넓힌다). 좌표 변환·범위 검사는 F17과 같다. 등산로 점이 하나도 없는 산은 버린다.
2. **지역**: 산 코드 앞 두 자리(시·도 코드) → `11 서울, 26 부산, 27 대구, 28 인천, 29 광주, 30 대전, 31 울산, 36 세종, 41 경기, 42 강원, 43 충북, 44 충남, 45 전북, 46 전남, 47 경북, 48 경남, 49 제주, 50 제주, 51 강원, 52 전북`. 표에 없으면 그 산은 버린다. 시·군·구는 이번 범위가 아니다.
3. **정상 위치** (위에서부터 먼저 되는 것):
   1. **OSM 봉우리**: 등산로 타일의 `peak` POI 중 이름이 산 이름과 같은 것(비교 전에 공백·괄호와 그 안 내용을 지운다), 또는 `<산 이름> 정상`인 것이 산의 등산로 범위(모든 점의 경계 상자)를 사방 3 km 넓힌 상자 안에 있으면 그 봉우리. 여럿이면 고도가 있는 것 중 가장 높은 것, 고도가 모두 없으면 경계 상자 중심에 가장 가까운 것.
   2. **산림청 정상 지점**: 정상 지점 중 DEM 고도가 가장 높은 것.
   3. **최고 꼭짓점**: 등산로 점 중 DEM 고도가 가장 높은 것.
4. **고도**: 1번 봉우리에 고도가 있으면 그 값, 아니면 정상 위치의 DEM 고도. 정수 m로 반올림한다. DEM은 Terrarium z12 타일에서 쌍선형 보간한다(고도 = R×256 + G + B/256 − 32768). 타일은 `--dem-cache`에 `<z>/<x>/<y>.png`로 저장해 다시 받지 않는다(`data/`는 gitignore). 동시 요청 최대 8개, 요청마다 30초 제한(`DEM_FETCH_TIMEOUT_MS`). 받은 바이트가 PNG 서명으로 시작해야 캐시에 넣는다(임시 `.part` 파일에 쓴 뒤 옮긴다). 시간 초과·PNG 아닌 응답을 포함해 실패하면 2번 재시도 후 스크립트를 실패로 끝낸다. PNG는 의존성 없이 `node:zlib`으로 푼다(8비트 RGB·RGBA, 비인터레이스, 필터 0–4).
5. **겹침 정리**:
   - 큐레이션 산과 이름이 같고(3번의 정규화) 정상이 10 km 안이면 산림청 산을 뺀다(큐레이션이 이긴다 — 즐겨찾기 id 유지).
   - 산림청 산끼리 이름이 같고 정상이 1 km 안이면 산 코드가 작은 것 하나만 남긴다.
6. **출력**: `{ version: 1, builtAt, kfsReferenceDate: '2016-12-31', mountains: Mountain[] }`. 산 필드: `id` = `kfs-<산 코드>`, `name`, `elevation`, `region`(2번), `summit`(소수 6자리), `nameEn` 없음. 산 코드 순으로 정렬한다. 쓰기 전에 앱과 같은 `isMountainCatalog`로 검사해 통과하지 못하면 쓰지 않고 실패로 끝낸다. 형식 버전은 `MountainCatalog.ts`의 `MOUNTAIN_CATALOG_VERSION` 하나를 같이 쓴다. 정상을 정하지 못한 산(DEM 값이 모두 유효하지 않음)은 버리고 따로 센다.

**앱**

- 큐레이션 명산 배열은 `src/shared/data/CuratedMountains.ts`의 `CURATED_MOUNTAINS`로 옮긴다(생성 스크립트도 여기서 읽는다 — 스크립트가 자기 출력에 기대지 않는다). `src/renderer/data/Mountains.ts`는 `MOUNTAINS`만 내보낸다: `MOUNTAINS` = 큐레이션(기존 순서) + 산림청 목록(고도 내림차순, 같으면 이름순). 합치기·정렬·검색은 공용 모듈 `src/shared/domain/mountain/MountainCatalog.ts`에 둔다(모바일 재사용).
  - `mergeMountainCatalog(curated, generated)`: 위 순서로 합친다. `id`가 큐레이션과 같은 산림청 산은 뺀다.
  - `searchMountains(mountains, query)`: 검색어(앞뒤 공백 제거, 소문자)가 비면 입력 그대로. 아니면 이름·영문 이름·지역 중 하나에 포함되는 산만 남기고, 이름이 검색어와 같음 → 이름이 검색어로 시작 → 나머지 순으로, 같은 단계 안에서는 입력 순서를 유지한다.
  - `isMountainCatalog(value)`: 묶은 JSON 형식 검사(생성 스크립트·테스트).
  - `readCatalogMountains(value, handleInvalid?)`: 형식이 맞으면 산 목록, 깨졌으면 `handleInvalid`를 부르고 빈 목록(렌더러는 `[RIDGELINE]` 경고를 남기고 큐레이션만 쓴다).
- 산 탐색 목록은 검색 결과 중 **앞 100개만 그린다**(`MOUNTAIN_LIST_RENDER_LIMIT`). 더 있으면 목록 끝에 "외 N개 — 검색어로 좁혀 보세요" 안내 줄(버튼 아님)을 두고, 목록 `<ul>`의 `aria-describedby`로 그 줄을 가리킨다(안내 줄이 있을 때만). 즐겨찾기·최근 본 산 목록은 지금처럼 전부 그린다.
- 산 탐색 섹션과 패널 머리의 개수 배지는 합친 목록 수다.
- GPX 가져오기의 "가까운 산 찾기"(F7)는 합친 목록에서 찾는다.
- 산림청 산을 즐겨찾기·최근 본 산에 저장할 수 있다(기존 저장 형식·검증 그대로 — 고도가 항상 있다).

**알려진 한계**: 산림청 자료 기준일이 2016-12-31이다. 정상 위치가 최고 꼭짓점일 때는 실제 정상과 다를 수 있다. DEM 고도는 수십 m 오차가 있을 수 있다. 같은 시·도에 이름이 같은 산이 여럿이면 지역만으로는 구분되지 않는다(고도로 구분).

### F19. 동서트레일

산림청 동서트레일(충남 태안 안면도 → 경북 울진 망양정, 계획 55구간 849 km) 중 **시범운영 32개 구간(약 512 km)**을 지도와 탐색 패널에 넣는다. 구간을 고르면 그 구간이 경로로 열려 고도 프로파일·소요 시간·가상 등산을 그대로 쓸 수 있다. 무료 기능이다.

**원천 (저장소에 넣지 않는다. 사람이 내려받는다)**

| 원천 | 받는 곳 | 내용 |
| --- | --- | --- |
| 노선도 GPX | 산림청 숲나들e 동서트레일 "2026 시범운영 구간 노선도 파일(GPX)" `ewt_gpx.zip` (2026-10-01 기준) | 트랙 하나(`<trk>`)에 트랙 조각(`<trkseg>`) 79개. **구간 구분·구간 이름이 없다**(트랙 이름 "34구간"은 원본 첫 객체의 속성이라 의미 없음). 조각 순서·방향이 뒤섞여 있고 길이 0인 조각, 같은 길을 반대로 겹친 짧은 조각이 섞여 있다. `<ele>`는 0·음수·`-inf`가 섞인 쓰레기 값이라 쓰지 않는다 |
| 코스정보 PDF | 같은 곳 `ewt_course.pdf` (32쪽, 구간당 한 쪽, 글자 없는 이미지) | 구간 번호, 거쳐 가는 지점, 거리(km), 시·군·구. 사람이 옮겨 적는다 |

- **이용 조건은 아직 확인하지 못했다**(숲나들e 이용 조건·공공누리 유형). 확인 전에는 생성한 데이터를 운영에 배포하지 않는다. 확인되면 이 줄을 결과로 바꾼다.
- 데이터 출처 표기(F16)에 `KFS_FOREST_TRIP`("산림청 숲나들e — 동서트레일", `https://www.foresttrip.go.kr/`)을 맨 뒤에 더한다.

**구간 정보 (`scripts/east-west-trail/EastWestTrailSections.ts` — 코스정보 PDF에서 옮겨 적은 상수)**

구간마다 `{ number, via: string[], officialKm, regions: string[] }`. `via`는 PDF 원 안의 지점 목록(첫 항목 = 시작, 마지막 = 끝), `regions`는 "시·군·구" 줄.

| 구간 | 지점 | km | 시·군·구 |
| --- | --- | --- | --- |
| 1 | 안면도 자연휴양림, 안면도 수목원, 방포해수욕장, 백사장항 | 15.9 | 태안군 |
| 2 | 백사장항, 청포대해수욕장, 몽산포해수욕장 | 14.6 | 태안군 |
| 3 | 몽산포해수욕장, 진산리해변, 태안읍행정복지센터 | 13.7 | 태안군 |
| 4 | 태안읍행정복지센터, 흥주사, 오석산, 팔봉산주차장 | 14.7 | 태안군, 서산시 |
| 5 | 팔봉산주차장, 금강산, 풍전저수지, 부춘산, 율목리마을 | 20.4 | 서산시 |
| 6 | 율목리마을, 간대산, 안국사지, 성당초등학교, 삼웅2리마을회관 | 14 | 서산시, 당진시 |
| 7 | 삼웅2리마을회관, 팔중리마을회관, 보원사지, 용현리 | 16.6 | 당진시, 서산시 |
| 8 | 용현리, 내포문화숲길예산센터, 옥계리, 대치리, 충의사 | 20.6 | 서산시, 예산군 |
| 9 | 충의사, 뫼넘이고개, 용봉산입구, 이응노생가기념관 | 11.5 | 예산군, 홍성군 |
| 10 | 이응노생가기념관, 홍천문화마을, 살포쟁이고개, 맞고개, 내포문화숲길홍성센터 | 11.7 | 홍성군 |
| 11 | 내포문화숲길홍성센터, 척괴마을, 광천읍, 오서산상담마을 | 15.4 | 홍성군 |
| 12 | 오서산상담마을, 내원사, 기러기재, 대현1리마을회관 | 15.8 | 홍성군 |
| 13 | 대현1리마을회관, 산성리, 위라1리마을회관 | 17.6 | 홍성군, 청양군 |
| 14 | 위라1리마을회관, 금자봉, 국사봉, 대룡1리 | 19 | 청양군, 공주시 |
| 20 | 봉산동버스기점, 문평동, 신탄진동, 삼정생태공원 | 14.7 | 대전시 |
| 21 | 삼정생태공원, 계족산성, 절고개, 대청호자연생태관 | 20.6 | 대전시 |
| 22 | 대청호자연생태관, 주산동, 신상동, 신촌동, 대정리 | 19.4 | 대전시 |
| 32 | 태성리, 유하리, 행촌리, 삼풍리 | 16.2 | 괴산군 |
| 33 | 삼풍리, 분지제, 분지리, 평전치, 하내리 | 19 | 괴산군, 문경시 |
| 34 | 하내리, 가은읍, 갈전리, 수예리마을회관 | 12.1 | 문경시 |
| 35 | 수예리마을회관, 안용2리, 양범리, 대조못, 모전동 | 19.6 | 문경시, 상주시 |
| 36 | 모전동, 점촌2동, 의곡리, 율곡2리, 이목리 | 17.4 | 문경시 |
| 46 | 의풍1리마을회관, 강변방면, 남대교, 오전리, 오전약수관광지주차장 | 16.8 | 단양군, 영주시, 봉화군 |
| 47 | 오전약수관광지주차장, 박달령, 주실령, 도심3리마을회관, 애당교 | 18.2 | 봉화군 |
| 48 | 애당교, 거포재, 한국산림과학고, 춘양면사무소 | 10.9 | 봉화군 |
| 49 | 춘양면사무소, 구영재골, 새장골, 아홉사리봉, 현동삼거리 | 10.2 | 봉화군 |
| 50 | 현동삼거리, 현동3리마을회관, 분천1리마을회관, 길이박골, 풍애교, 분천역 | 15.4 | 봉화군 |
| 51 | 분천역, 척구마을, 승부역, 원곡교 | 16.5 | 봉화군, 울진군 |
| 52 | 원곡교, 쌍전리, 큰넓재, 한나무재, 소광리 | 12.2 | 울진군 |
| 53 | 소광리, 너삼밭재, 찬물내기, 바릿재, 두천리 | 13.2 | 울진군 |
| 54 | 두천1리, 흥륜사, 보부천상부계곡, 중섬교 | 15 | 울진군 |
| 55 | 중섬교, 찬물내기, 막금마을, 수곡대교, 망양정해수욕장 | 20 | 울진군 |

연속한 구간끼리 묶은 **구간 묶음** 4개: 1–14, 20–22, 32–36, 46–55(묶음 사이는 아직 개통하지 않은 구간이라 노선이 끊겨 있다). 모든 구간은 서쪽(안면도)에서 동쪽(울진)으로 이어진다.

**생성 (개발용 스크립트)**

`npm run east-west-trail -- --gpx <노선도 .gpx 또는 ewt_gpx.zip> --out src/shared/data/EastWestTrail.json`. 결과 JSON은 **저장소에 커밋한다**(원천은 커밋하지 않는다). zip이면 안의 `.gpx` 하나를 읽는다(파일 이름 인코딩은 보지 않는다 — 0개이거나 2개 이상이면 실패).

1. **읽기**: 모든 `<trkseg>`(그리고 `<rte>`가 있으면 `<rtept>`)의 점을 `{lng, lat}`로 읽는다. 고도는 버린다. 경위도 범위를 벗어난 점은 버린다.
2. **그래프**: 2 m 안의 점을 한 꼭짓점으로 합치고, 조각 안의 이웃한 점을 간선(길이 = 하버사인 거리)으로 잇는다. 길이 0 간선은 버린다. 조각의 양 끝점을 **이음점**으로 기억한다.
3. **줄 잇기**: 연결 요소의 끝(차수 1 꼭짓점)끼리 50 m 안이면 간선으로 잇는다(원본에 3 m 안팎의 틈이 있다). 그 뒤 연결 요소마다 가장 서쪽 꼭짓점에서 가장 먼 꼭짓점 A, A에서 가장 먼 꼭짓점 B를 구하고(최단 거리 기준), A–B 최단 경로를 그 요소의 **줄**로 삼는다(겹친 짧은 조각·곁가지는 여기서 빠진다). 줄은 서쪽 끝(경도가 작은 끝)에서 시작하게 뒤집는다.
4. **묶음 배정**: 길이 5 km 미만의 줄은 버리고(경고), 남은 줄을 시작 경도 순으로 정렬한다. 줄 수가 구간 묶음 수(4)와 다르면 실패한다. i번째 줄 = i번째 묶음. 줄 길이가 묶음 공식 거리 합과 25% 넘게 다르면 실패한다.
5. **구간 나누기**: 묶음 안에서 구간 경계 k(구간 k와 k+1 사이)의 **목표 위치** = 줄 길이 × (구간 1..k 공식 거리 합 ÷ 묶음 공식 거리 합). 목표 위치에서 줄을 따라 `min(1.5 km, 이웃한 두 구간 중 짧은 구간 공식 거리의 15%)` 안에 이음점이 있으면 가장 가까운 이음점에서 자르고(원본 조각 경계가 구간 경계인 곳이 많다), 없으면 목표 위치에서 자른다(필요하면 선분 위에 점을 새로 만든다). 경계점은 앞 구간의 끝점이자 뒤 구간의 시작점이다.
   - 구간 정보에 선택 필드 `startAnchor?: GeoPoint`(구간 시작 지점의 실제 좌표)가 있으면 그것이 먼저다: 줄 위에서 가장 가까운 점이 1 km 안이면 그 점에서 자른다(아니면 경고하고 위 규칙). 묶음 첫 구간의 앵커는 쓰지 않고, 앞 경계보다 앞에 떨어지는 앵커도 경고하고 쓰지 않는다. 이번 데이터에는 아직 없다(나중에 경계를 바로잡을 때 쓴다).
6. **단순화·반올림**: 구간마다 Douglas–Peucker(허용 오차 3 m)로 줄이고 좌표를 소수 6자리로 반올림한다. 길이(`lengthKm`)는 단순화 전 줄에서 재고 소수 1자리로 반올림한다.
7. **보고**: 구간마다 번호·공식 km·잰 km·차이(%)·시작 경계 결정 방식(이음점/비율/앵커, 묶음 첫 구간은 줄 끝)을 표로 출력한다. 차이가 20%를 넘는 구간은 경고로 표시한다(실패는 아님).
8. **출력**: `{ version: 1, builtAt, referenceDate: '2026-10-01', sections: EastWestTrailSection[] }`. 구간 필드: `number`, `via`, `officialKm`, `regions`, `lengthKm`, `path: [lng, lat][]`. 번호 순. 한 구간 한 줄로 쓴다(diff 가독성). 쓰기 전에 앱과 같은 `isEastWestTrailData`로 검사해 통과하지 못하면 쓰지 않고 실패한다.

**앱**

- 공용 도메인 `src/shared/domain/eastwesttrail/EastWestTrail.ts`: 타입(`EastWestTrailData`, `EastWestTrailSection`), 형식 버전 `EAST_WEST_TRAIL_VERSION = 1`, `isEastWestTrailData(value)`(버전, `sections` 배열 1개 이상, 번호 1–99 정수·중복 없음, `via` 문자열 2개 이상, `officialKm`·`lengthKm` 0 초과 유한수, `regions` 문자열 1개 이상, `path` 점 2개 이상·경위도 범위), `formatEastWestTrailTitle(section)` → `동서트레일 N구간`, `formatEastWestTrailRoute(section)` → `<첫 via> → <끝 via>`, `toEastWestTrailMountainId(number)` → `ewt-<number>`.
- 데이터는 **처음 필요할 때 지연 로드**한다(`import()` — 동서트레일 레이어가 켜져 있으면 지도가 준비된 뒤, 또는 동서트레일 섹션을 처음 열 때). 형식이 깨졌으면 `[RIDGELINE]` 경고를 남기고 동서트레일을 빈 목록으로 본다(앱은 계속 동작).
- **지도 레이어**: `LayerId.EAST_WEST_TRAIL`(`east-west-trail`, 기본 켜짐, 계정 설정에 저장 — 알 수 없는 키 처리 등 기존 규칙 그대로). 레이어 패널에 "동서트레일" 행. 소스 `MapSourceId.EAST_WEST_TRAIL`(구간마다 LineString, 속성 `number`), 레이어: 바탕선(`EAST_WEST_TRAIL_CASING`) + 선(`EAST_WEST_TRAIL_LINE`, 주황 계열 단색, 등산로 선보다 굵게, 경로 선보다 아래) + 구간 번호 글자(`EAST_WEST_TRAIL_LABEL`, `N구간`, 선을 따라 배치, 줌 9 이상). 경로·선택 강조 레이어보다 아래, 등산로 선보다 위.
- **지도에서 고르기**: 동서트레일 선을 누르면 그 구간을 연다(아래). 클릭 판정은 투명한 넓은 선(`EAST_WEST_TRAIL_HIT`, 등산로 `TRAIL_HIT`과 같은 폭)으로 하고, 그 위에서는 커서를 포인터로 바꾼다. 실수로 눌러 지금 경로를 잃지 않도록, 지도 클릭으로는 **현재 경로가 없거나 현재 경로가 저장하지 않은 동서트레일 구간일 때만** 연다(사용자가 그린 경로·GPX·저장한 계획이 열려 있으면 열지 않고 "목록에서 구간을 고르면 현재 경로를 바꿉니다." 안내 토스트). 판정은 순수 함수로 둔다. 경로 편집 중(웨이포인트 클릭) 동작과 겹치지 않게, 기존 등산로 클릭과 같은 우선순위 규칙을 따른다(구현 시 현재 클릭 처리 순서를 확인해 동서트레일 선은 경로 계획 클릭보다 뒤에 둔다 — 경로를 그리는 중이면 선 클릭으로 구간을 열지 않는다).
- **탐색 패널**: "산 탐색" 아래에 접는 섹션 "동서트레일"(개수 배지 = 구간 수, 기본 접힘). 행마다 `N구간` · `<시작> → <끝>` · `<공식 km> km` · 시·군·구(쉼표로). 선택된 구간은 강조한다. 로드 전·실패 상태도 보여 준다(불러오는 중 / "동서트레일 정보를 불러오지 못했습니다").
- **구간 열기**: 구간의 `path`를 경로로 연다 — GPX 가져오기(F7)와 같은 고정 경로 로드를 쓴다. 고도는 DEM에서 샘플링한다(`hasElevation: false`). 웨이포인트는 시작·끝 두 점. 산은 임시 산 `{ id: 'ewt-<N>', name: '동서트레일 N구간', region: 시·군·구(쉼표), elevation: 0, summit: path 가운데 점 }`. 경로 이름 = `동서트레일 N구간 (<시작> → <끝>)`. 지도는 구간 전체가 보이게 맞춘다. 성공 토스트 "동서트레일 N구간을 경로로 불러왔습니다."
- **경로 작성 그래프에 넣기** (2026-12-09): 동서트레일 선은 등산로 데이터(OSM·산림청)와 다른 출처라, 그대로는 선 위를 눌러도 스냅할 노드가 없다. 데이터를 불러오면 구간 선형을 경로 작성 그래프에 더한다(`buildRoutingGraph` — `buildEastWestTrailRoutingTrails` + `addLinkedTrails`). 노드 id는 `ewt-route/<lng>,<lat>`(이어지는 구간의 끝점·시작점은 같은 노드), 동서트레일 점마다 30 m(`EAST_WEST_TRAIL_LINK_METERS`) 안의 가장 가까운 등산로 노드와 이어 등산로와 오갈 수 있다. 지도에 그리는 등산로 목록(`network.trails`)에는 넣지 않는다. 등산로 네트워크가 없으면(확대 전) 그래프도 없다. 경유점을 추가할 때 가져온 경로(열어 둔 구간 등)의 경유점이 그래프 노드 25 m 안에 있고 서로 이어지면 먼저 그래프에 붙여 이어서 편집할 수 있게 한다.
  - 이미 열린 구간(현재 산 id가 `ewt-<N>`이고 경로가 있음 — 경로를 지웠으면 다시 연다)을 다시 고르면 경로를 다시 만들지 않고 지도만 구간 전체에 맞춘다(이름·메모·출발 시각·저장 연결 유지).
  - 실패 상태의 섹션에는 "다시 시도" 버튼을 둔다.
  - 임시 산 id 접두사를 목록으로 넓힌다: `gpx-`, `ewt-` 모두 즐겨찾기·최근 본 산 대상이 아니다(`isTransientMountainId`).
  - 연 구간은 보통 경로처럼 저장(F7·F12)·GPX 내보내기(구독)를 할 수 있다.

**알려진 한계**: 원본 GPX에 구간 구분이 없어 경계는 거리 비율·원본 조각 경계로 추정한다 — 실제 구간 경계와 수백 m~1 km 넘게 어긋날 수 있다(`startAnchor`로 바로잡을 수 있게 열어 둔다). 공식 거리와 GPX에서 잰 거리가 다른 구간이 있다(원본 그대로). 미개통 23개 구간과 북부 지선은 없다 — 새 노선도가 나오면 구간 정보를 늘리고 다시 생성한다.

### F20. 공유 미리보기 (OG 태그, 2026-12-08)

웹 주소를 카카오톡·슬랙·트위터(X)·페이스북 등에 붙여 넣으면 제목·설명·이미지가 담긴 미리보기 카드가 뜨게 한다. 대상은 웹 빌드(`src/web/index.html` → `dist-web/index.html`)만이다(데스크탑·모바일 앱은 공유 대상이 아니다).

- **태그** (모두 정적 HTML에 넣는다 — 카카오톡 등 스크래퍼는 JS를 실행하지 않는다)
  - 기본: `<meta name="description">`, `<link rel="canonical">`
  - Open Graph: `og:type`(`website`), `og:site_name`(`Trail Studio`), `og:title`, `og:description`, `og:url`, `og:locale`(`ko_KR`), `og:image`, `og:image:secure_url`, `og:image:type`(`image/png`), `og:image:width`(1200), `og:image:height`(630), `og:image:alt`
  - Twitter: `twitter:card`(`summary_large_image`), `twitter:title`, `twitter:description`, `twitter:image`, `twitter:image:alt`
  - 아이콘: `<link rel="icon">`(PNG), `<link rel="apple-touch-icon">`(180px)
- **문구**: 제목 "Trail Studio — 3D 등산 계획", 설명 "실제 위성영상과 지형 위에서 산을 미리 오르고, 경로·고도·기상·일몰까지 한 번에 계획하세요." (한 곳의 상수로 두고 태그들이 함께 쓴다)
- **절대 주소**: 카카오톡은 `og:image`·`og:url`이 절대 https 주소여야 한다. 빌드 시 `VITE_PUBLIC_SITE_URL`을 기존 `resolvePublicSiteBase` 규칙(https만, 사용자 정보·쿼리·해시 없음)으로 검증해 기준 주소로 쓴다. 값이 없거나 잘못되면 OG·Twitter·canonical 태그 중 절대 주소가 필요한 것(`og:url`, `og:image`, `og:image:secure_url`, `twitter:image`, `canonical`)과 이미지 없이는 뜻이 없는 이미지 하위 태그(`og:image:type`·`width`·`height`·`alt`, `twitter:image:alt`)는 넣지 않고 빌드 경고를 출력한다(빌드는 계속). 제목·설명·아이콘 등 나머지 태그는 항상 넣는다. 태그는 dev 서버에도 넣어도 되지만 절대 주소 규칙은 같다.
- **이미지**: `src/web/public/OgImage.png`(1200×630, 1MB 미만 — 카카오톡 권장: 800×400 이상, 5MB 이하, 가로형). 다크 배경(#111418 계열)에 앱 아이콘·"Trail Studio"·한 줄 소개를 넣는다. 원본은 `build/OgImage.html`로 두고 `npm run og-image`(macOS 개발용 스크립트, `scripts/RenderOgImage.mjs`)로 PNG를 만든다. 결과 PNG는 커밋한다. 아이콘 PNG(`src/web/public/Icon-180.png`, `Icon-32.png` 등)도 `build/Icon.png`에서 만들어 커밋한다.
- **CSP·보안 헤더**: 이미지는 같은 출처 정적 파일이라 CSP 변경이 없어야 한다. `vercel.json` 캐시 규칙과 충돌이 없는지 확인한다(이미지 파일명은 해시가 없으므로 캐시를 길게 두지 않는다).
- **카카오톡 캐시**: 카카오톡은 스크랩 결과를 캐시하므로, 배포 후 미리보기가 갱신되지 않으면 카카오 개발자 도구 "공유 디버거"(developers.kakao.com/tool/debugger/sharing)에서 URL 캐시를 초기화한다. 이 절차를 `docs/ServerSetup.md` 웹 배포 절에 적는다.
- **테스트**: 태그 생성 함수(순수 함수, 예: `src/shared/web/OpenGraphTags.ts`)에 대해 — 올바른 기준 주소일 때 모든 태그와 절대 주소(경로가 있는 기준 주소 포함), 잘못된/빈 기준 주소일 때 절대 주소 태그가 빠지고 나머지는 남는지, 문구·이미지 크기 값, 속성 값 HTML 이스케이프. 빌드 결과 `dist-web/index.html`에 대한 검사는 선택.

### F21. 소개 페이지 (2026-12-08)

**주소 (2026-12-08 변경)**: 앱은 웹 루트(`/`)에 두고, 소개 페이지는 `/about/`에 둔다. 처음에는 소개를 `/`, 앱을 `/app/`에 배포했으나 서비스를 루트에 두기로 바꿨다.

- 소개 페이지 링크("웹에서 시작하기" 등)는 `/`(앱)로 간다. 앱 쪽에는 소개로 가는 링크를 두지 않는다(이번 범위 밖).
- `/app`·`/app/`(잠깐 배포됐던 주소)와 그 아래로 오는 요청은 쿼리·해시를 유지한 채 `/`로 넘긴다(`vercel.json` `redirects` 규칙 하나 `/app/:path(.*)` → `/:path`, 308·영구 — 로그인 복귀 `code`·결제 복귀·`subscribe` 쿼리 포함. `/app`은 `trailingSlash`로 `/app/`이 된 뒤 `/`로 넘어간다). `/about` → `/about/`은 `trailingSlash`.
- 앱의 주소 생성(데스크탑 구독 화면 `<사이트>/?subscribe=1`, 약관·개인정보처리방침·등산로 타일 경로, OG `canonical`/`og:url`)은 F21 이전처럼 루트 기준으로 되돌린다. `/`로 오는 앱용 쿼리를 넘기던 규칙(이전 주소 호환)과 소개 페이지 스크립트의 넘기기는 없앤다.
- OG: `/`(앱)와 `/about/` 모두 같은 공유 이미지·문구, 각자 `canonical`·`og:url`.
- Supabase Redirect URLs의 `<사이트>/app/` 항목은 남겨 두어도 무해하다(웹은 다시 `<사이트>/`로 돌아온다).

스타일은 제품 소개 페이지(드론 제조사 제품 페이지 류)의 시네마틱한 구성을 참고하되, 다른 회사의 로고·문구·이미지·폰트 파일은 쓰지 않는다 — 이미지는 Trail Studio 앱 화면 캡처만 쓴다.

**구성 (위에서 아래로)**

1. 상단 고정 내비게이션: 왼쪽 브랜드 마크 + "Trail Studio"(소개 페이지 `/about/`로), 오른쪽 섹션 앵커(3D 지형·경로 분석·가상 등산·기상·모바일)와 "웹에서 시작하기" 버튼. 스크롤하면 반투명 검정 배경 + 블러. 모바일 폭에서는 앵커를 숨기고 버튼만.
2. 히어로: 화면 전체(100svh)를 채우는 3D 지형 캡처 위에 아주 큰 제목 "Trail Studio", 한 줄 부제 "산을 오르기 전에, 먼저 걸어 보세요.", CTA 두 개("웹에서 시작하기 ›" → `/`(앱), "더 알아보기 ›" → 첫 기능 섹션). 하단 그라데이션으로 검정에 녹아든다.
3. 핵심 수치 띠(스펙 하이라이트): 큰 숫자 + 작은 설명 4개. 수치는 코드·스펙에서 확인되는 사실만 쓴다(예: 산 목록 약 3,000개(F18), 고도 프로파일 20 m 간격(F3), 가상 등산 1×–16× 배속(F5), 시간별 예보 48시간(F6)). 구현 시 실제 값을 확인해 맞춘다.
4. 기능 섹션 5개 — 각 섹션은 작은 대문자 라벨, 큰 제목, 2줄 이내 설명, 화면 폭 가득 또는 크게 놓인 앱 캡처:
   - 3D 지형 (F2): "실제 위성영상 위의 실제 지형"
   - 경로 계획·분석 (F3·F4): 고도 프로파일·거리·누적 상승·예상 시간
   - 가상 등산 (F5): 등산자 시점 플라이스루
   - 기상·일조 (F6): 일몰 전 하산 여유·야간 경고. 기상 탭은 Plus 전용이라 게스트 세션으로 캡처할 수 없으므로 앱 캡처 대신 **글자·수치 패널**(HTML/CSS)로 보여 준다 — 수치 띠와 같은 큰 숫자 + 회색 설명 3개(48시간 시간별 예보: 기온·체감·풍속·강수확률·운량 / 일몰 대비 여유 60분 미만이면 알림 / 일출 전·일몰 뒤 이동 30분 이상이면 "어둠 속 이동" 경고 — `useDaylightCardState`의 `MARGIN_WARNING_MINUTES`·`DARK_WARNING_MINUTES`), 장식용 해 궤적 선(SVG, `aria-hidden`). 가짜 앱 화면은 만들지 않는다.
   - 모바일 산행 동반 (MobileSpec): 계획을 폰으로, 현재 위치·경로 이탈·일몰 경고, GPX 내보내기
5. 플랫폼 섹션: 웹(지금 사용 가능 — "웹에서 시작하기"), Android(지금 사용 가능 — "Google Play에서 받기", 2026-12-12 공개), iOS(지금 사용 가능 — "App Store에서 받기", 2026-12-13 공개).
6. 마지막 CTA: 큰 문구 + "웹에서 시작하기".
7. 푸터: 개인정보처리방침(`/Privacy.html`)·이용약관(`/Terms.html`) 링크(소개 페이지 기준 `../Privacy.html`·`../Terms.html`), 데이터 출처 한 줄(Esri, AWS Terrain Tiles, OpenStreetMap contributors, 산림청), © Trail Studio.

**시각 규칙**

- 배경 순검정(`#000`), 텍스트 흰색·회색 2단계, 버튼 배경은 흰 글자 대비 AA를 위해 `#2D72D2`(hover `#215DB0`), 앱 액센트 `#4C90F0`은 검정 위 작은 강조에만. 큰 제목은 굵고 자간을 좁힌다(`clamp()`로 데스크탑 96px 안팎 ↔ 모바일 44px 안팎). 시스템 글꼴(`-apple-system`, `Pretendard` 같은 웹폰트를 새로 받지 않는다 — 외부 요청 없음).
- 스크롤에 들어올 때 이미지·문구가 살짝 아래에서 떠오르며 나타난다(IntersectionObserver, 한 번만). 히어로 이미지는 스크롤에 따라 약간 확대(scale 1 → 1.08)·어두워진다. `prefers-reduced-motion: reduce`면 모든 움직임을 끈다.
- 이미지: `src/web/public/landing/`(배포 시 사이트 루트의 `/landing/` — 소개 페이지에서는 `../landing/`)의 `Hero.webp`·`Flythrough.webp`(16:9, 화면 폭 가득)·`Terrain.webp`·`Route.webp`(16:10, 둥근 틀)·`Mobile.webp`(390×844, CSS로 그린 휴대폰 틀 안). `npm run capture-landing`(`scripts/CaptureLandingShots.mjs`)이 공개 사이트의 앱(사이트 루트, 다른 주소는 `CAPTURE_URL`)을 게스트 세션으로 열어 캡처해 만든다. `alt`는 실제 캡처 내용(지도만 보이는지 등)에 맞춘다. 파일이 없으면 깨진 그림 대신 어두운 틀만 남는다.
- 반응형: 1440 / 1024 / 768 / 390 폭에서 깨지지 않는다. 이미지는 `<picture>`/`srcset` 또는 적절한 크기의 WebP(+PNG/JPEG 대체 없이 WebP만도 허용 — 지원 브라우저 기준), `loading="lazy"`(히어로 제외), `width`/`height`로 레이아웃 밀림 방지.
- 접근성: 의미 있는 `alt`, 제목 계층(h1 한 개), 키보드 포커스 표시, 대비 AA.

**구현**

- 정적 페이지: React·지도 번들을 싣지 않는다. Vite 멀티 페이지 빌드 — `src/web/index.html`(앱, 사이트 루트)과 `src/web/about/index.html`(소개, 작은 TS 하나 + CSS — 스크립트·스타일은 `src/web/landing/`). 소개 페이지 JS·CSS는 합쳐 50 KB(gzip 전) 이하를 목표로 한다.
- 소개 페이지 스크립트(`src/web/landing/` 아래 PascalCase 파일)는 스크롤 표시·내비 배경·히어로 효과만 하고, 순수 로직(예: 스크롤 진행률 → scale/opacity 계산)은 테스트 가능한 함수로 분리한다.
- **이전 주소 호환**: 잠깐 앱을 두었던 `/app`·`/app/`·`/app/…`은 쿼리를 유지한 채 `/`·`/…`로 넘긴다 — `vercel.json` `redirects`의 규칙 하나 `{ "source": "/app/:path(.*)", "destination": "/:path", "permanent": true }`(308). Vercel은 `trailingSlash`를 `redirects`보다 먼저 적용하고 source를 path-to-regexp strict·대소문자 구분으로 해석한다. 그래서 `/app`은 `trailingSlash`가 `/app/`으로 넘긴 뒤 이 규칙이 `/`로 넘기고(308 두 번), `/app/x/y`는 `/app/x/y/` → `/x/y/`, `/app/index.html`은 `/index.html`로 간다. `/apple/`·`/application/x/` 같은 경로는 맞지 않고, 목적지가 다시 규칙에 맞지 않아 반복되지 않는다(`/app/:path*`는 strict에서 `/app/`에 맞지 않아 쓰지 않는다). 해시는 브라우저가 유지한다. 루트로 오는 앱용 쿼리는 앱이 그대로 읽으므로 따로 넘기지 않는다. 옛 기본 주소 host로 온 요청은 이 규칙보다 앞선 host 조건 규칙이 새 주소로 넘긴다(F23).
- 앱 쪽 주소: 데스크탑이 여는 웹 구독 화면 주소(`<사이트>/?subscribe=1`), 결제(포트원 빌링키 발급) 복귀 주소(현재 페이지 = `<사이트>/`), 개인정보처리방침·이용약관·트레일 타일 상대 경로(`./Privacy.html` 등 — 앱과 같은 디렉터리), OG `canonical`/`og:url`(`<사이트>/`)은 루트 기준이다. CSP·OG 주입은 두 HTML 모두. 웹 OAuth redirect는 현재 페이지(origin + pathname)를 쓰므로 `<사이트>/`이다 — Supabase Redirect URLs에 `<사이트>/`가 있어야 한다(`docs/ServerSetup.md` 4절·배포 절). 잠깐 등록했던 `<사이트>/app/` 항목은 남겨 두어도 무해하다.
- `vercel.json`: `/`·`/index.html`·`/about/`·`/about/index.html`은 `no-cache`.
- dev·preview 서버: `npm run dev:web`에서 `/`는 앱, `/about/`은 소개. `/app`·`/app/…`은 쿼리를 유지한 채 `/`·`/…`로, `/about`은 `/about/`으로 한 번에 302 넘긴다(`src/shared/web/DevRedirectPath.ts` — 배포의 `trailingSlash`·`redirects`를 거친 최종 목적지와 같다. 테스트가 같은 사례 목록으로 둘을 함께 검사한다).

**테스트**: 스크롤 진행률 계산(경계값·reduced motion), dev 서버 넘기기 판정(`/app`·`/app/…` → `/`, `/apple` 등은 그대로), `vercel.json` redirect(host 조건 없는 규칙은 `/app/:path(.*)` 하나, 쿼리 조건 규칙 없음, `trailingSlash` — 옛 host 규칙은 F23)를 Vercel 순서(trailingSlash → redirects, strict·대소문자 구분)로 따라간 최종 목적지가 dev 서버와 같은지와 반복 없음, 루트 기준 주소 생성 함수(구독 화면·결제 복귀·개인정보처리방침), 빌드 산출물에 `dist-web/index.html`(앱, React 진입점)·`dist-web/about/index.html`(소개, React·지도 번들 없음, JS+CSS 50 KB 이하)이 모두 있고 각각 CSP·OG 태그와 맞는 `canonical`이 들어가는지.

**범위 밖**: 다국어, 설치 파일 다운로드(데스크탑 설치 파일 배포 위치가 정해지면 추가), 동영상 히어로.

### F22. 등산로 현장 제보 (2026-12-08)

등산로에서 본 상황(통제·위험·길 훼손·시설 고장 등)을 지도 위 위치에 남기고, 다른 사용자도 지도에서 본다. 데스크탑·웹·모바일 모두에서 제보하고 볼 수 있다.

**제보 내용**

- 종류(`FieldReportKind` enum, 하나 선택): `CLOSURE` 통제·출입 금지, `HAZARD` 위험(낙석·결빙·붕괴·급류 등), `TRAIL_DAMAGE` 길 훼손·유실, `FACILITY` 시설 고장(데크·로프·이정표·화장실 등), `WILDLIFE` 야생동물 출몰, `OTHER` 기타.
- 위치: 위도·경도(필수, 한국 범위 밖도 허용하되 유효 좌표만), 그 지점의 DEM 고도(선택, 앱이 샘플링해 넣는다).
- 메모: 1–300자(앞뒤 공백 제거 후, 제어문자 불가). 필수.
- 작성 시각(서버 `now()`), 만료 시각: 작성 후 30일(`FIELD_REPORT_TTL_DAYS`). 만료된 제보는 목록·지도에서 보이지 않는다(서버 조회 조건).
- 사진은 이번 범위 밖(공개 사진의 개인정보·검수 문제 — 나중에 Storage와 함께).

**권한·공개**

- 보기: 누구나(비로그인 포함). 조회 결과에는 작성자 식별 정보(`user_id`·이메일·이름)를 넣지 않고, 로그인한 경우 내 제보인지(`is_mine`)만 알려 준다.
- 제보하기: 로그인 필요 — 비로그인이면 로그인 창(F12-A)을 "제보하려면 로그인해 주세요."로 연다. 구독(Plus)과 무관하게 무료.
- 삭제: 작성자 본인만. 수정은 없다(지우고 다시 쓴다).
- 남용 방지(서버에서 강제): 계정당 24시간에 20건까지(insert 트리거), 메모 길이·좌표 범위 check 제약. 운영자는 SQL Editor에서 행을 지운다(검수 UI는 범위 밖).

**서버 (`supabase/migrations/0004_FieldReports.sql`, 멱등)**

- 테이블 `public.field_reports`: `id uuid pk default gen_random_uuid()`, `user_id uuid not null default auth.uid() references auth.users on delete cascade`, `kind text not null check (kind in (...))`, `lat double precision check (-90..90)`, `lng double precision check (-180..180)`, `elevation_m double precision null check (유한·−500..9000)`, `note text not null check (char_length(note) between 1 and 300 and note = btrim(note, E' \n\t\r'))` — 앞뒤 공백·줄바꿈·탭·CR이 붙은 값과 공백만 있는 값은 거부(클라이언트는 trim한 값을 보낸다), `created_at timestamptz not null default now()`, `expires_at timestamptz not null default now() + interval '30 days'`. 인덱스: `(lat, lng)`, `(expires_at)`, `(user_id, created_at)`.
- RLS: `authenticated`는 본인 행만 insert(`user_id = auth.uid()`)·delete. select 정책은 본인 행만(직접 조회는 막는다) — 공개 조회는 아래 함수로만.
- `created_at`·`expires_at`은 BEFORE INSERT 트리거가 서버 시각으로 덮어쓴다(클라이언트 값 무시).
- 개수 제한 트리거: 같은 `user_id`의 최근 24시간 행이 20개 이상이면 거부(오류 메시지로 분류 가능하게 고정 문구/코드). 계정 단위 advisory 잠금으로 동시 insert를 직렬화한다(READ COMMITTED 격리 수준 전제). 알려진 한계: 남아 있는 행만 세므로, 지우고 다시 올리면 24시간에 20건 넘게 올릴 수 있다(동시에 남는 제보는 20건 이하) — 의도적으로 그대로 둔다.
- 조회 함수 `public.ridgeline_list_field_reports(min_lat, min_lng, max_lat, max_lng)`: security definer, `search_path = ''`, `anon`·`authenticated`에 execute. 만료되지 않은 행 중 경계 상자 안의 것을 최신순 최대 500개, 열은 `id, kind, lat, lng, elevation_m, note, created_at, expires_at, is_mine(= user_id = auth.uid())`. 경계 상자가 비정상(최소>최대, 범위 밖, 한 변 5° 초과 — 클라이언트 격자 값의 부동소수 오차를 위해 5.000000001까지 허용)이면 빈 결과.
- `docs/ServerSetup.md`에 적용 절차·제보 지우기 SQL을 적는다.

**클라이언트 공통 (`src/shared`·`src/renderer`)**

- 순수 로직(`src/shared/report/` 등): `FieldReportKind` enum과 한글 라벨·아이콘 색, 입력 검증(`validateFieldReportDraft` — 메모 정규화·길이, 좌표), 서버 행 디코드(형식이 깨진 행은 버림), 경과 시간 표시("3시간 전", "2일 전"), 조회 경계 상자 계산(지도 화면 경계를 0.05° 격자 단위로 바깥쪽으로 넓히고 — 조금 움직여도 같은 상자 — 한 변이 5°를 넘으면 화면 가운데 기준 5°로 자르기).
- 저장소: `CloudGateway`에 `callRpc`(rpc)·`insertRow`(insert 후 returning 행)를 더하고 `FieldReportRepository`(조회 rpc·insert·delete). insert 응답은 본인 행 select 정책으로 돌려받는다. 조회는 세션이 없어도 되므로 anon 클라이언트로도 부른다(Supabase 설정이 없으면 기능 전체를 숨긴다).
- 상태: `FieldReportStore`(목록, 불러오기 상태, 선택한 제보, 작성 중 초안/모드).
- 불러오기: 지도 이동이 멈춘 뒤(moveend) 0.8초 디바운스로 현재 경계 상자를 조회한다. 같은 상자 재조회는 30초 안에는 건너뛴다. 줌 9 미만이면 조회하지 않고 목록을 비운다. 늦게 온 응답은 버린다 — 제보·삭제가 끝나면 그 전에 보낸 조회 응답도 버리고(쓰기 전 목록으로 덮지 않게) 같은 화면을 다시 조회한다. 조회 실패 안내는 연속 실패 중 처음 한 번만, 조회에 성공하면 다시 알린다.
- 오류는 기존 `CloudRequestError` 분류를 쓴다(인증 만료 → 로그아웃 처리, 한도 초과 → "하루 제보 한도(20건)를 넘었습니다. 내일 다시 시도해 주세요.", 네트워크 → 기존 문구).

**지도 표시 (데스크탑·웹·모바일 공용)**

- 레이어 `LayerId.FIELD_REPORTS`("현장 제보", 기본 켬, 레이어 패널 토글 — 설정 저장 규칙은 기존 레이어와 같다. 모바일은 레이어 패널이 없어 늘 켠다). 종류별 색 원형 마커 + 종류 아이콘 글자, 지면에 붙여 그린다(3D 지형 위). 같은 지점 근처는 클러스터.
- 마커를 누르면 팝업/시트: 종류, 메모, "N시간 전 제보", 만료까지 남은 날, 내 제보면 "삭제"(확인 후). 데스크탑·웹은 인스펙터 객체 탭(`ObjectType.FIELD_REPORT`)에 같은 정보를 보여 준다.

**제보하기**

- 데스크탑·웹: 지도 툴바의 "제보" 버튼 → 제보 모드(지도 우클릭 메뉴는 앱에 우클릭 메뉴 틀이 없어 이번 범위 밖): 커서가 십자, 지도를 한 번 클릭해 위치를 정하면 작성 창(모달: 종류 선택 버튼들, 메모 textarea와 글자 수, "제보하기"/"취소"). Esc로 모드·창 취소(입력 칸에서 누른 Esc·다른 요소가 이미 처리한 Esc는 제외). 가상 등산이 시작되면 제보 모드·작성 창을 닫는다(제출 중 제외). 종류 버튼들은 radiogroup(roving tabindex, 화살표·Home·End로 이동), 메모 칸은 글자 수를 `aria-describedby`로 잇는다. 경로 계획 클릭과 겹치지 않게 제보 모드 동안 웨이포인트 추가를 막는다.
- 모바일(계획 상세 = 현재 위치 화면): 하단에 "제보" 버튼 → 현재 위치(정확도 100 m 이내, 2분 안의 최근 위치)가 있으면 그 위치로, 없으면 지도 가운데 십자선 위치로 작성 시트(종류·메모). 시트에서 "지도에서 위치 고르기"로 십자선 모드로 바꿀 수 있다. 오프라인이면(`navigator.onLine` — 데스크탑·웹도 같다) "연결되면 다시 시도해 주세요." 안내(대기열 저장은 범위 밖).
- 성공하면 지금 화면의 조회 상자 안일 때 목록에 바로 넣고(밖이면 다음 조회에서 받는다) 토스트 "제보했습니다. 30일 동안 표시됩니다." 데스크탑·웹은 레이어가 꺼져 있었으면 켠다(모바일은 늘 켜져 있어 레이어 설정을 건드리지 않는다). 실패하면 초안을 유지한다.
- 연속 제출 방지: 제출 중 버튼 잠금.

**테스트**

- 순수 로직: 종류 enum·라벨, 초안 검증(경계값 0·1·300·301자, 공백만, 제어문자, 좌표 범위·NaN), 행 디코드(깨진 행 버림, 모르는 kind 버림), 경과 시간 표시, 경계 상자 계산(5° 자르기, 줌 9 미만).
- 저장소: rpc 인자·insert 본문(user_id·시각을 보내지 않음)·delete, 오류 분류(한도 초과 문구).
- 서비스·스토어: 디바운스·같은 상자 건너뛰기·늦은 응답 버림, 비로그인 제보 → 로그인 창, 성공 시 목록 추가, 삭제 후 제거, 로그아웃 시 `is_mine` 제거(다시 조회).
- 모바일: 위치 선택 규칙(정확도·없음 → 지도 가운데).
- 마이그레이션 SQL 정적 검사(기존 마이그레이션 테스트 방식이 있으면 따른다): RLS 켬, anon에 테이블 권한 없음, 함수 security definer + search_path.

**범위 밖**: 사진, 제보 수정, "아직 그래요/해결됨" 확인 투표, 부적절 신고·검수 UI, 푸시 알림, 오프라인 대기열.

### F23. 서비스 이름 변경: Trail Studio (2026-12-08)

서비스 이름을 **Ridgeline → Trail Studio**로 바꾼다. 유료 등급은 **Trail Studio Plus**. 콘셉트는 "출발 전 집에서 3D로 먼저 걷는 산행(인도어 하이킹)"이며 소개 문구는 그대로 둔다.

**바꾸는 것 (사용자에게 보이는 것 + 앱 식별자)**

- 화면 문구: 앱·모바일·소개 페이지·로그인 창·구독 화면·설정·토스트 등에 보이는 `Ridgeline`/`RIDGELINE` → `Trail Studio`/`TRAIL STUDIO`, `Ridgeline Plus` → `Trail Studio Plus`. 브랜드 마크 옆 글자(대문자 자간 표기)는 `TRAIL STUDIO`.
- 웹 HTML: 앱(`src/web/index.html`)·소개 페이지(`src/web/about/index.html`)·개인정보처리방침·이용약관의 `<title>`, 본문 서비스명, 푸터 ©. OG(`OpenGraphTags.ts`) `SITE_TITLE`은 `Trail Studio — 3D 등산 계획`, `og:site_name`은 `Trail Studio`. 공유 이미지(`OgImage.png`)에 글자로 이름이 박혀 있으면 새 이름으로 다시 만든다(없으면 그대로).
- 개인정보처리방침·이용약관: 서비스 이름만 바꾸고 조항 내용은 바꾸지 않는다. 시행일/개정 이력이 있으면 "서비스 명칭 변경" 한 줄을 남긴다.
- 데스크탑: 창 제목(`APP_NAME`), `electron-builder.yml`의 `productName: Trail Studio`, `shortcutName`, `copyright`, `appId: app.trailstudio.desktop`, 설치 파일 이름(`Trail Studio-<버전>-<arch>.dmg` 등 — electron-builder 기본 규칙).
- **데스크탑 사용자 데이터 보존**: 이름이 바뀌어도 `userData`(계획 파일·캐시) 경로는 **지금과 같아야 한다**. 현재 실제로 쓰이는 경로(앱 이름 결정 규칙 — `app.setName` 호출 시점과 `package.json`/`productName`에 따른 결과)를 확인해, 그 폴더 이름을 상수로 고정하고 `app.whenReady()` 전에 `app.setPath('userData', join(app.getPath('appData'), <기존 폴더 이름>))`로 지정한다. 경로 계산은 순수 함수로 분리해 테스트한다.
- 모바일 앱 ID: iOS·Android 모두 `app.trailstudio`(`capacitor.config.ts` `appId`, iOS `PRODUCT_BUNDLE_IDENTIFIER`, Android `applicationId`·`namespace`·`strings.xml`의 `package_name`·`custom_url_scheme`, `MainActivity`의 패키지 선언과 디렉터리 `app/trailstudio/`). 앱 표시 이름 `Trail Studio`(`appName`, Android `app_name`·`title_activity_main`, iOS `CFBundleDisplayName`).
- 로그인 딥링크: `ridgeline://auth/callback` → `trailstudio://auth/callback`(`OAUTH_MOBILE_SCHEME`, Android intent-filter, iOS `CFBundleURLSchemes`, 주석·문서). 스토어 출시 전이므로 옛 scheme은 남기지 않는다.
- 웹 주소: 기본 주소를 `https://trail-studio.vercel.app`으로 옮긴다(Vercel 프로젝트에 별칭 추가). 옛 주소 `ridgeline-beige-chi.vercel.app`으로 오는 요청은 `vercel.json` `redirects`의 `has: [{type: 'host', value: 'ridgeline-beige-chi\\.vercel\\.app'}]` 규칙(Vercel은 `value`를 정규식으로 보므로 점을 이스케이프한다)으로 같은 경로·쿼리를 유지한 채 새 주소로 **308** 넘긴다. 다만 옛 주소에서 **시작한** 로그인·결제는 새 주소에서 끝나지 않는다 — PKCE verifier·Supabase 세션이 옛 origin 저장소에 있으므로 복귀 쿼리(`?code=` 등)가 넘어가도 이어받을 수 없다. 전환 뒤 새 주소에서 시작한 흐름만 정상 완료된다. 이 규칙은 `trailingSlash`·기존 `/app` 넘기기와 함께 시뮬레이션 테스트한다.
- 문서: `docs/Spec.md`·`docs/MobileSpec.md`·`docs/ServerSetup.md`의 제품 이름·주소·딥링크를 새 값으로. 제목 줄 `# RIDGELINE — …` → `# TRAIL STUDIO — …`.

- **알려진 한계 (의도적으로 받아들임, 2026-12-08 결정)**: 브라우저 저장소는 주소(origin)별로 따로라서, 옛 주소에 남은 IndexedDB(기기에만 저장한 계획·캐시)와 localStorage(로그인 세션·`ridgeline.*` 설정)는 새 주소로 옮겨지지 않는다. 옛 주소는 모든 경로가 넘어가므로 그 데이터는 사실상 볼 수 없다. 로그인한 사용자는 새 주소에서 다시 로그인하면 되고(클라우드 계획은 그대로), 로그인하지 않고 기기에만 저장한 웹 계획은 잃는다. 사용자가 거의 없는 시점이라 이전 페이지를 만들지 않는다.

**바꾸지 않는 것 (내부 식별자 — 기존 데이터·서버와의 호환)**

- 브라우저 저장소 키(`ridgeline.*`), IndexedDB 이름(`ridgeline`), DB 함수·트리거 이름(`ridgeline_*`), 서버 오류 코드(`RIDGELINE_*`), 로그 접두어 `[RIDGELINE]`, 지도 스타일 내부 이름, Vite 플러그인 이름, 테스트용 예시 주소(`ridgeline.example.app`), `package.json` `name`, 저장소·폴더 이름.

**운영 작업 (코드 밖, 배포 전에 — `docs/ServerSetup.md`에 절차로 적는다)**

1. Vercel 프로젝트에 `trail-studio.vercel.app` 별칭 추가(옛 별칭은 유지 — 넘기기용).
2. `.env.local`의 `VITE_PUBLIC_SITE_URL`을 `https://trail-studio.vercel.app`으로(사용자가 직접 수정).
3. Supabase Authentication → URL Configuration: Site URL을 새 주소로, Redirect URLs에 `https://trail-studio.vercel.app/`·`trailstudio://auth/callback` 추가(옛 항목은 넘어가는 동안 남겨 둔다).
4. 결제 Edge Function 비밀 `ALLOWED_ORIGINS`에 `https://trail-studio.vercel.app` 추가.
5. 그다음 웹 배포. 배포 뒤 옛 주소 → 새 주소 308, 새 주소에서 로그인·구독 화면 확인.
6. 2번 이후 모바일(`npm run mobile:sync`)·데스크탑 앱을 다시 빌드한다(이미 빌드된 번들에는 옛 `VITE_PUBLIC_SITE_URL`이 박혀 있다).

**테스트**

- OG: `SITE_TITLE`·`og:site_name` 새 값.
- OAuth 콜백: `trailstudio://auth/callback` 수락, `ridgeline://auth/callback`·`trailstudio://auth/callbackx`·다른 host 거부.
- 데스크탑 `userData` 경로 함수: 새 이름에서도 기존 폴더 이름으로 계산.
- `vercel.json`: 옛 host의 `/`, `/?code=x`, `/about/`, `/app/?subscribe=1` → 새 주소 같은 경로·쿼리로 308(앱 `/app` 넘기기와 겹쳐도 최종 목적지가 새 주소 `/`·쿼리 유지), 새 host 요청은 넘기지 않음.
- 이름 잔존 검사: `src/**/*.{ts,tsx,html,css}`, `src/web/public/*.html`, `capacitor.config.ts`, `electron-builder.yml`, Android `strings.xml`·`AndroidManifest.xml`, iOS `Info.plist`에 사용자에게 보이는 `Ridgeline`(대소문자 무시 `ridgeline` 단어)이 남아 있지 않은지 — 위 "바꾸지 않는 것"의 패턴(`ridgeline.`·`ridgeline_`·`RIDGELINE_`·`[RIDGELINE]`·`ridgeline-*-csp` 등 플러그인 이름·IndexedDB 이름·지도 스타일 이름)은 허용 목록으로 뺀다.

**범위 밖**: 로고 그림 변경(현재 산 모양 마크 유지), 유료 도메인 구매, 저장소 이름 변경, 내부 식별자 이전.

### F24. 화면 영역 등산로 표시 (2026-12-08)

지금은 산을 골라야 그 산 정상 주변(±0.04°·±0.05°)의 등산로만 보인다. 바꾼 뒤에는 **지도를 일정 수준 이상 확대하면 화면에 보이는 지역의 등산로·POI가 산 선택과 무관하게 모두 보인다.** 데스크탑·웹 지도(렌더러)에 적용한다. 모바일 산행 화면은 범위 밖(계획 경로만 그린다).

**언제 불러오나**

- 지도 이동이 멈춘 뒤(`moveend`/`idle`) 0.6초 디바운스(`VIEWPORT_TRAIL_DEBOUNCE_MS`)로 판단한다. 가상 등산(플라이스루) 중에는 불러오지 않고, 가상 등산이 끝나면(`FlythroughStore.isActive` true→false) 마지막 화면으로 다시 예약한다.
- 등산로 타일 기준 주소가 설정되지 않은 빌드(데스크탑 `VITE_PUBLIC_SITE_URL` 없음 등 — 등산로가 모두 공용 Overpass로 가는 경우)에서는 화면 영역 조회를 아예 하지 않는다. 렌더러는 `window.hike.hasTrailTiles()`(HikeApi, IPC 없이 바로 답함 — 데스크탑 preload는 main과 같은 규칙으로 빌드 시 값에서, 웹·모바일은 게이트웨이의 타일 주소 유무로)로 안다.
- 줌이 `VIEWPORT_TRAIL_MIN_ZOOM`(11) 이상일 때만. 그보다 작으면 새로 받지 않는다(이미 받은 등산로는 지우지 않고 그대로 둔다 — 레이어의 기존 minzoom 규칙이 있으면 따른다).
- 화면 경계 상자(`map.getBounds()`)의 **중심이 `TRAIL_TILE_COVERAGE`(국내 타일 범위) 안일 때만**. 국외는 공용 Overpass 부담 때문에 지금처럼 산을 골랐을 때만 받는다. 또 실제로 보낼 요청 상자(받지 않은 칸만 덮는 상자)의 **중심도** 범위 안이어야 한다 — `TrailTileService`가 요청 상자 중심으로 타일·Overpass를 고르므로, 화면 중심은 안이어도 국경 쪽 칸만 남았으면 요청하지 않는다.
- 요청 영역: 화면 경계를 0.1° 칸 격자(`TrailTileFormat`의 칸과 같은 격자)에 맞춰 바깥쪽으로 넓힌 상자. 한 변이 `MAX_BOUNDS_SPAN_DEGREES`(0.5°)를 넘으면 화면 중심 기준 0.5°로 자른다(입력 검증 한도). 이미 받은 칸만으로 덮이는 영역이면 요청하지 않는다(같은 칸 재요청 방지 — 서비스 캐시도 있지만 요청·그래프 재구성을 줄인다).
- 늦게 도착한 이전 요청 결과는, 그 뒤에 산을 바꿨거나 사용자 데이터가 초기화됐다면 버린다. 화면만 움직인 경우엔 버리지 않고 합친다(받은 데이터는 유효하다). 받는 중인 칸도 덮인 것으로 보고 다시 요청하지 않는다. 요청 상자의 북·동 끝은 칸 경계보다 1e-9° 안쪽으로 둬 부동소수 오차로 0.5° 검증에 걸리지 않게 한다. 사용자 데이터가 초기화되면 받아 둔 칸을 모두 비우고 같은 화면을 다시 받는다.

**어떻게 합치나**

- 탐색 상태의 등산로 네트워크(`ExploreStore.network`·`graph`)를 **누적 합집합**으로 둔다: 산 선택으로 받은 영역 + 화면 영역으로 받은 칸들. 등산로·POI는 id로 중복 제거(먼저 들어온 것 유지). 그래프(`buildTrailGraph`)는 합친 등산로로 다시 만든다. 그래서 화면 영역으로 받은 등산로도 선택·하이라이트·경로 작성(스냅·경로 탐색)에 그대로 쓰인다. `fetchedAt`은 산 영역·화면 영역 응답 중 가장 늦은 조회 시각이다(반영 시각이 아님).
- 응답은 모아서 반영한다(합친 네트워크·그래프 재구성을 응답마다 하지 않게): 받는 중인 요청이 모두 끝나면 바로 한 번, 아직 남은 요청이 있으면 첫 응답 뒤 `VIEWPORT_TRAIL_FLUSH_MS`(0.25초) 동안 온 것을 한 번에. 산 영역 도착·산 선택은 그때까지 모은 것을 함께 바로 반영한다.
- 산을 새로 고르면 지금처럼 네트워크를 그 산 영역으로 새로 시작하되, 이미 받아 둔 화면 영역 칸 중 **(산을 고른 시점의) 현재 화면 안에 있는 칸과 작성 중인 경로(경유점·구간 좌표)가 지나는 칸만 유지**한다(테스트로 고정). "현재 화면"은 `moveend`마다 디바운스를 기다리지 않고 바로 갱신한 **실제 화면 경계가 걸치는 칸 전부**다 — 줌 11 미만이거나 국내 범위 밖이어도, 한 변 5칸 자르기 없이 그대로 쓴다(퇴출 보호의 "현재 화면"도 같다). 산 영역을 받는 동안에도 네트워크를 비우지 않고 남긴 칸의 등산로를 보여 준다(`networkState`는 지금처럼 LOADING). 버린 진행 중 요청이 덮던 현재 화면 칸은 곧 다시 받는다. 산 영역 조회가 실패해도 화면 영역 등산로는 남는다.
- 메모리 한도: 누적 칸 수가 `VIEWPORT_TRAIL_MAX_CELLS`(60칸 — 화면 최대 25칸의 2배 남짓. 칸당 평균 등산로 약 500개, 많은 칸은 1만 개 이상이라 그래프 재구성이 수백 ms를 넘지 않게 잡은 값. 보호 칸만으로 넘으면 넘는 채로 둔다)를 넘으면 **현재 화면·선택한 산 영역·작성 중인 경로(경유점·구간 좌표)가 지나는 칸이 아닌** 칸을 오래된 순(마지막으로 화면에 들어온 시각)으로 버린다. 경로가 있는 동안 경로가 지나는 칸은 버리지 않는다.
- 상태 표시: 화면 영역 로딩은 기존 `networkState`를 LOADING으로 바꾸지 않는다(지도 진행 바를 깜빡이지 않게). 별도 `viewportTrailState`를 둔다. 상태 바의 OSM 표시는 `networkState`가 IDLE(산 영역 조회 없음)이면 `viewportTrailState`를 보여 준다(`selectTrailSourceState`). 실패하면 토스트를 한 번만(같은 오류가 계속되면 다시 띄우지 않음, 성공하면 초기화) "등산로 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." — 산 선택 경로의 토스트·문구는 그대로. "이 지역에서 등산로 데이터를 찾지 못했습니다." 토스트는 산 선택 때만.

**산을 고르지 않은 상태**

- 등산로·POI 레이어는 산 선택 없이도 그린다. 클릭하면 객체 탭에 그 등산로·POI가 보인다(기존 동작과 같은 경로). 경로 작성 진입 조건(산 선택 필요 여부)은 바꾸지 않는다: 화면 영역 등산로로 그래프가 채워져도 **산을 골랐고 그래프가 있을 때만**(`selectCanEditRoute`) "경로 작성" 버튼이 켜지고, `setEditing(true)`·`addWaypointAt`도 같은 조건이 아니면 "산을 먼저 선택하세요" 토스트만 띄운다.
- 경로 난이도용 `maxSacScale`은 산 영역 네트워크가 준비됐을 때(`networkState` READY)만 네트워크에서 계산한다. 계획을 열 때 산 영역이 오기 전(LOADING)이나 실패(ERROR)면 화면 영역의 무관한 등산로를 쓰지 않고 비워 둔다(도착 뒤 다시 분석한다).

**구조**

- 순수 로직 `src/renderer/map/ViewportTrailCells.ts`(또는 shared): 화면 경계 → 칸 키 목록·요청 상자 계산(격자 맞춤, 0.5° 자르기, 범위 판정), 이미 받은 칸으로 덮이는지, 퇴출 대상 칸 고르기(보호 칸 제외, 오래된 순), 네트워크 합치기(id 중복 제거).
- 서비스 `src/renderer/service/ViewportTrailService.ts`: 디바운스·요청·토큰·합치기·그래프 재구성·실패 토스트. `MountainService`의 네트워크 설정과 합치기 규칙을 공유한다.
- 지도 훅 `useViewportTrailSync`(기존 지도 이벤트 훅 패턴을 따른다)가 `moveend`에서 서비스에 화면 경계·줌을 넘긴다.

**테스트 (먼저 작성)**: 칸 계산(경계·음수 경도 없음·격자 맞춤·0.5° 자르기·범위 밖 거부·최소 줌·실제 화면 칸·요청 상자 중심 범위), 덮임 판정, 퇴출(보호 칸 유지, 한도, 순서), 합치기(id 중복, 순서), 서비스(디바운스, 같은 칸 재요청 안 함, 산 변경 뒤 늦은 결과 버림, 화면 이동만이면 합침, 실패 토스트 1회, 플라이스루 중 무시·종료 뒤 재예약, 산 선택 없이도 네트워크가 채워짐, 동시 응답 한 번에 반영, fetchedAt, 타일 주소 없음, 산 선택 때 경로 칸·디바운스 전 화면 유지, 퇴출 때 산 영역 보호, 산 영역 실패 뒤에도 유지, 화면 요청 중 산 재변경), 경로 작성 진입 조건·maxSacScale·OSM 표시(`RouteEditGate.test.ts`), `hasTrailTiles`(게이트웨이·preload).

**범위 밖**: 모바일 산행 화면, 국외 화면 영역 자동 조회, 낮은 줌 개요(줌 11 미만 요약 표시), 등산로 타일 형식 변경.

### F25. 등산로·POI의 상위 산 표시 (2026-12-08)

F24로 산을 고르지 않고도 확대만 하면 등산로·POI를 고를 수 있게 됐지만, 객체 탭의 '상위 산'은 지금 고른 산(`ExploreStore.mountain`)이 있을 때만 보이고 그 산이 실제 상위 산인지도 따지지 않는다. 바꾼 뒤에는 **고른 등산로·POI가 어느 산의 것인지 산 선택과 무관하게 보여 준다.**

**상위 산 찾기** (순수 함수 `findParentMountain`, `src/renderer/service/ParentMountain.ts`)

- 입력: 대상(등산로면 좌표 목록과 id, POI면 한 점), 산 목록(`MOUNTAINS` — 큐레이션 + 산림청 산, F18), 지금 고른 산(없으면 null).
- 1순위 — 산림청 등산로 id(`kfs/<산 코드>/<일련번호>/<조각>`)이고 산 목록에 `kfs-<산 코드>` 산이 있으면 그 산.
- 2순위 — 지금 고른 산의 정상이 대상까지 `PARENT_MOUNTAIN_MAX_METERS`(5,000 m) 이내면 고른 산(정상 근처 다른 봉우리보다 사용자가 고른 산을 우선). (산 목록에 있는 산일 때만 — 임시 산(GPX·동서트레일) 제외)
- 3순위 — 정상이 대상(등산로는 좌표 중 가장 가까운 점, POI는 그 점)에서 가장 가까운 산, 단 5,000 m 이내. 같은 거리면 산 목록 순서(큐레이션 먼저).
- 없으면 null. 계산량을 줄이려고 대상 경계 상자를 5 km만큼 넓힌 위·경도 상자 밖의 산은 거리 계산 전에 거른다.
- 큐레이션 산과 정상 10 km 안에서 겹치는 산림청 산은 목록에 없으므로(F18), 그런 산의 산림청 등산로는 2·3순위로 찾는다.

**보여 주기** (객체 탭, `ObjectModel`)

- 등산로·POI의 '상위 산' 링크 그룹을 지금 고른 산 대신 `findParentMountain` 결과로 채운다. 결과가 없으면 그룹을 숨긴다(지금과 같은 숨김 규칙).
- 등산로 부제목 앞에 산 이름을 붙인다: `북한산 · T3 어려운 산행`(상위 산이 없으면 지금 그대로). POI 부제목도 같은 방식: `북한산 · 봉우리`.
- 등산로·POI 속성에 `산` 행(산 이름, 없으면 `—`)을 `종류` 바로 뒤에 추가한다. POI의 `정상까지`는 상위 산 정상까지 거리로 바꾼다(없으면 `—`).
- 상위 산 링크를 누르면: 이미 고른 산이면 지금처럼 그 산 객체를 고르고 정상으로 이동, 다른 산이면 산 검색에서 고를 때와 같이 `selectMountain(mountain)`으로 그 산을 고른다.
- 객체 탭은 산 목록을 `ObjectContext.mountains`로 받는다(`useObjectTabState`가 `MOUNTAINS`를 넘긴다). 경로·경유점·사진 등 다른 객체의 '상위 산'은 지금처럼 고른 산을 쓴다.

**테스트 (먼저 작성)**: `findParentMountain`(산림청 id 일치, 코드가 목록에 없을 때 거리로, 고른 산 우선, 5 km 한도 밖 null, 가장 가까운 점 기준, 같은 거리면 목록 순서, OSM id), `describeObject` 등산로·POI(산 선택 없이 상위 산 링크·부제목·`산` 행, 상위 산 없음, POI 정상까지).

**범위 밖**: 지도 위 라벨·툴팁에 산 이름 표시, 산림청·OSM 산 경계(폴리곤) 기반 판정.

### F26. 산 선택 없이 경로 시작·등산로 위치 안내·등산로로 경로 만들기 (2026-12-08)

F24·F25 뒤에도 산을 고르지 않으면 "경로 작성"이 꺼져 있고, 고른 등산로가 어디서 어디로 이어지는지 알기 어렵다. 데스크탑·웹 렌더러에 적용한다(모바일 산행 화면은 범위 밖).

**A. 산을 고르지 않아도 경로 작성 시작**

- "경로 작성" 버튼(지도 툴바·경로 탭)은 등산로 그래프가 있으면 켠다(`selectCanStartRoute`: 그래프 노드가 1개 이상 — 산 영역이든 화면 영역이든). 경로 작성 상태 자체의 조건(`selectCanEditRoute`: 산 + 그래프)은 그대로 둔다.
- 산 없이 경로 작성을 켜면(`setEditing(true)`) 먼저 산을 자동으로 고른다: 기준은 지금 고른 등산로·POI가 있으면 그 대상의 상위 산(F25 `findParentMountain`, 5 km), 고른 대상이 없거나 그 상위 산이 없으면 지도 화면 중심점에서 정상이 가장 가까운 산(`ROUTE_MOUNTAIN_SEARCH_METERS` 10 km 이내). 찾으면 `selectMountain(mountain, { keepRoute: true, fly: false, protectPoints })`로 고르고 원래 선택(등산로·POI)을 되돌린 뒤 경로 작성을 켠다. `protectPoints`는 기준 대상(등산로·POI)의 좌표로, 산 영역을 새로 시작할 때 그 좌표가 지나는 화면 영역 칸을 화면 밖이어도 남긴다(F24의 현재 화면·작성 중인 경로 칸과 같이) — 화면을 옮긴 뒤 고른 등산로로 시작해도 그래프에서 빠지지 않는다. 못 찾으면 "근처에서 산을 찾지 못했습니다. 산을 먼저 선택하세요." 경고 토스트만 띄운다. 산을 고른 뒤에도 그래프가 비어 있으면 "등산로를 불러오는 중입니다. 잠시 후 다시 시도하세요." 경고 토스트를 띄우고 켜지 않는다.
- 그래프가 아예 없으면 지금 문구(`ROUTE_NEEDS_MOUNTAIN_MESSAGE`)를 그대로 쓴다.

**B. 고른 등산로의 위치 안내**

- 지도: 고른 등산로 강조선 양 끝에 "시작"·"끝" 표시(작은 원 + 글자 라벨)를 그린다. 시작은 등산로 좌표의 첫 점, 끝은 마지막 점이다. 등산로가 아닌 객체를 고르면 지운다.
- 객체 탭 속성에 `시작 지점`·`끝 지점` 행을 추가한다(`길이` 뒤). 값은 그 끝점에서 `TRAIL_END_PLACE_METERS`(300 m) 안의 **이름 있는 POI** 중 가장 가까운 것: `○○봉 · 봉우리 · 120 m`(이름 · 종류 · 거리). 없으면 `이름 있는 지점 없음`.
- 기존 '연결된 등산로' 그룹을 끝별로 나눈다: `시작 쪽 연결 등산로`(첫 노드를 공유), `끝 쪽 연결 등산로`(마지막 노드를 공유), `중간에서 갈라지는 등산로`(그 밖에 노드를 공유). 그룹마다 최대 `MAX_LINKS`개, 빈 그룹은 숨긴다. 양 끝이 같은 노드(고리)면 시작 쪽에만 넣는다.

**C. 이 등산로로 경로 만들기**

- 등산로 객체 탭에 "이 등산로로 경로 만들기" 버튼을 둔다.
- 경로 작성 상태가 아니면 A와 같은 규칙으로 산을 고르고(기준은 이 등산로) 경로 작성을 켠다. 산을 못 찾으면 A와 같은 토스트로 끝낸다.
- 경유점이 없으면: 경유점 = [등산로 시작 노드, 끝 노드], 구간 = [등산로 좌표 그대로].
- 작성 중인 경로가 있으면 끝에 이어 붙인다: 마지막 경유점에서 등산로 두 끝 노드까지 그래프 최단 경로를 구해 더 짧은 쪽 끝(같으면 시작)을 들어가는 끝으로 삼는다. 마지막 경유점이 그 끝이 아니면 최단 경로 구간과 함께 그 끝을 경유점으로 넣고, 이어서 반대쪽 끝을 경유점으로, 등산로 좌표(들어가는 방향으로 뒤집기 포함)를 구간으로 넣는다. 두 끝 모두 연결되지 않으면 "이전 경유점과 등산로로 연결되지 않는 지점입니다." 경고 토스트. 마지막 경유점이 가져온 경로(노드 없음)면 지금의 "가져온 경로는 이어서 편집할 수 없습니다…" 토스트.
- 등산로 시작·끝 노드가 그래프에 없으면 "이 등산로는 경로로 쓸 수 없습니다." 경고 토스트.
- 기존 커밋 경로(`commitGeometry`)로 반영해 분석·되돌리기 규칙을 그대로 따른다. 선택은 그 등산로로 둔다.

**테스트 (먼저 작성)**: 시작 가능 조건, 자동 산 선택(고른 등산로 기준·상위 산 없으면 화면 중심으로·화면 중심 기준·못 찾음·선택 복원·keepRoute·화면 밖 기준 등산로 칸 유지·선택 뒤 그래프 빔), 끝점 근처 지명(가장 가까운 이름 있는 POI, 300 m 밖, 이름 없는 POI 제외), 연결 등산로 끝별 분류(고리 포함), 경로 만들기(새 경로, 이어 붙이기 가까운 끝·뒤집기·이미 끝에 있음, 연결 안 됨, 가져온 경로, 노드 없음, 경로 작성 아님 → 산 선택 후 시작).

**범위 밖**: 역지오코딩(외부 지명 검색), 모바일, 등산로 방향(오르막·내리막) 판정.

### Plus 전문 기능 로드맵 (2026-12-08 결정)

Trail Studio Plus에 전문 계획 기능을 더한다. 아래 순서로 하나씩 스펙을 상세화해 구현한다(각 기능은 별도 PR).

| 번호 | 기능 | 대상 | 상태 |
| --- | --- | --- | --- |
| F27 | 구간별 산행 시간표 | 데스크탑·웹 | 완료 |
| F28 | 탈출로 분석 | 데스크탑·웹 | 완료 |
| F29 | 경사·난이도 정밀 분석(구간 경사 분포·급경사 표시·경로 비교) | 데스크탑·웹 | 완료 |
| F30 | 다일 산행·종주 계획(일자별 구간·숙박 지점) | 데스크탑·웹 | 완료 |
| F31 | 계획 공유(링크) + 초대한 사람이 수정 — 동시 수정은 나중 저장이 덮어씀(실시간 공동 편집 아님) | 데스크탑·웹(서버) | 완료 |
| F32 | 오프라인 지도 팩 — OpenFreeMap 경로 주변 타일(자체 호스팅 안 함) | 모바일(MobileSpec M2·17절) | 이번 (구현됨) |

산행 계획서 출력(PDF)은 하지 않는다. 이탈·일몰 알림은 화면이 켜진 동안만 울리는 지금 방식(MobileSpec M1)을 유지하고 백그라운드 알림은 넣지 않는다.

### F27. 구간별 산행 시간표 (2026-12-08)

경로의 경유점마다 도착·출발 시각을 계산해 보여 준다. 기존 예상 소요 시간(F4, Tobler 이동 시간만)에 사람·짐·휴식을 반영한다. 데스크탑·웹 렌더러에 적용한다(모바일은 범위 밖 — 저장된 설정을 읽지 않는다).

**A. 설정 (`TimetableSettings`, 계획에 함께 저장)**

| 항목 | 값 | 기본 |
| --- | --- | --- |
| 페이스 `pace` | `HikingPace` enum: `SLOW`(이동 시간 ×1.3) · `NORMAL`(×1.0) · `FAST`(×0.8) | `NORMAL` |
| 짐 `pack` | `PackWeight` enum: `LIGHT`(×1.0) · `MEDIUM`(×1.1) · `HEAVY`(×1.25) | `LIGHT` |
| 휴식 `restMinutesPerHour` | 걷기 60분마다 쉬는 분. 0–30 정수 | 10 |
| 경유점별 머무는 시간 `stayMinutes` | 경유점 순서와 같은 길이의 분 배열(0–600 정수). 출발점·도착점 값은 쓰지 않는다 | 모두 0 |

- 설정이 없는 옛 계획은 기본값으로 읽는다. 범위를 벗어난 값·모르는 enum 값은 기본값으로 바꾼다(`normalizeTimetableSettings`). `stayMinutes` 길이가 경유점 수와 다르면 모자란 자리는 0, 남는 자리는 버린다.
- 경유점을 추가·삭제·뒤집기 하면 `stayMinutes`도 같은 자리를 따라 움직인다(추가된 자리는 0, 뒤집으면 배열도 뒤집는다). 형상과 머묾 배열은 스토어에 한 번의 `set`으로 함께 바뀐다(길이가 어긋난 중간 상태를 내보내지 않는다).
- 전체 초기화(`clearRoute`)는 머묾 배열만 비우고 페이스·짐·휴식은 그대로 둔다. 경로 상태 리셋(`resetRoute` — 산 변경·계획 불러오기·로그아웃)은 설정 전체를 기본값으로 되돌린다(불러온 계획은 그 계획의 설정을 다시 읽는다).
- 경유점 수가 음수·NaN·무한대면 머묾 배열 길이는 0, 소수는 내림으로 본다.
- 설정은 기존 계획 저장 형식에 선택 필드로 들어간다(옛 버전이 읽어도 깨지지 않게 — 서버 스키마 변경 없음, 크기 제약 안).

**B. 계산 (`buildTimetable`, 순수 함수 — `src/shared/domain/route/Timetable.ts`)**

입력: 구간별 Tobler 이동 시간(초, 기존 `legStats[i].durationSeconds`)·구간 거리, 출발 시각, 설정.

- 구간 이동 시간 = Tobler 시간 × 페이스 배율 × 짐 배율.
- 구간 휴식 시간 = 구간 이동 시간 ÷ 60분 × `restMinutesPerHour`(비례 — 구간 경계에서 끊기지 않게 연속 값으로 계산).
- 경유점 i 도착 = 직전 경유점 출발 + 구간 이동 + 구간 휴식. 경유점 i 출발 = 도착 + `stayMinutes[i]`(마지막 경유점은 출발 없음).
- 결과: 경유점별 행(`도착 시각`·`머무는 분`·`출발 시각`·`누적 거리`·`누적 경과`), 합계(`이동`·`휴식`·`머묾` 초와 `activeSeconds`(이동 + 휴식 + 머묾)·`elapsedSeconds`(출발부터 최종 도착까지 벽시계 경과) — 숙박(F30)이 없으면 둘은 같다. F30 전의 `totalSeconds`는 이 둘로 나눴다).
- 출발 시각이 유효한 날짜가 아니거나, 구간이 없거나, **출발 + 전체 경과가 Date 범위(±8.64e15 ms)를 벗어나면 빈 결과**(`EMPTY_TIMETABLE` — 시각 문자열을 만들기 전에 검사해 예외를 내지 않는다).
- 표시 시각(도착·출발)은 분 단위로 반올림한다.

**C. 일몰 역산 (`computeLatestDeparture`, 순수 함수 — 같은 파일 또는 `TimetableDaylight.ts`)**

- 전체 소요 시간과 일조 카드가 이미 계산한 일조 결과(기존 `DaylightPlanner` — 비교 기준 태양일의 일출·일몰, 일조는 한 번만 계산해 넘긴다)로 "**늦어도 HH:mm 출발**"을 계산한다: 일몰 − 여유 30분(`SUNSET_BUFFER_MINUTES`) − 전체 소요 시간을 **분 단위로 내린다**("늦어도"이므로 늦게 안내하지 않는다).
- **내린 시각**이 그날 일출보다 이르면(해가 떠 있는 동안 끝낼 수 없음) 시각 대신 "하루 안에 마치기 어렵습니다"를 보인다.
- 박명 종료 이후 출발이면 다음 태양일의 일몰로 역산하므로 "늦어도" 시각이 출발일 다음 날이 될 수 있다(표시는 D의 `+N일`).
- 일조 결과가 없거나 역산 시각이 Date 범위를 벗어나면 null(표시하지 않음).
- 시간표를 쓸 수 있는 계정이면 Tobler 단순 시간 대신 **시간표 기준**을 쓴다(무료·잠김이면 기존 그대로):
  - 일조 카드(F6)의 예상 하산·여유 — 전체 소요 시간(숙박이 있으면 1일차 소요 — F30). 이때 여유 부족 경고는 "휴식 시간을 고려하면…" 대신 "(휴식·머묾 포함)"으로 밝히고, 산행 막대 설명에도 "휴식·머묾 포함"을 붙인다.
  - 가상 등산 HUD의 경과·예상 시각·전체 시간, 장면 시각(SUN 시간대 셀·3D 조명·날씨 효과 — `useSceneClockSync`), 프로파일 hover ETA — 모두 같은 `resolveRouteElapsed`(시간표 경과 `computeFlythroughElapsed`, 없으면 Tobler 경과)를 쓴다. 경유점 거리 배열 길이가 시간표와 다르면 Tobler 경과로 폴백한다.
  - 기상 탭의 산행 시간대 창 — 전체 소요 시간(숙박이 있으면 1일차 소요 — F30).
- **분석 중에는 시간표를 만들지 않는다**: 경로 분석 상태가 `READY`가 아니면(뒤집기 직후처럼 경유점 수가 그대로여도 `legStats`가 옛 순서일 때) 시간표는 null이고 위 화면은 모두 기존 Tobler 시간으로 폴백한다.

**D. 화면 (경로 탭)**

- 기존 구간 표(`LegTableView`) 아래에 "산행 시간표" 섹션을 둔다.
  - 설정 줄: 페이스(3단 선택), 짐(3단 선택), 휴식(분/시간 숫자 입력).
  - 시간표: 번호 배지 + 라벨("출발"/"경유"/"도착" — 번호는 배지에만 둔다) / 도착 / 머묾(분 입력 — 중간 경유점만) / 출발 / 누적 거리. 좁은 패널(내용 폭 약 336px)에서는 표를 가로로 스크롤한다(`overflow-x: auto` 래퍼).
  - 요약: KPI 3칸(전체 소요 — 휴식·머묾 포함 / 이동 / 도착 예정), 그 아래 한 줄 "휴식 … · 머묾 …", "늦어도 HH:mm 출발"(기준 문구 "일몰 N분 전 도착 기준"은 `SUNSET_BUFFER_MINUTES`에서 만든다) 또는 하루 안에 마칠 수 없다는 경고.
  - 분석 중이거나 계산할 수 없으면 표·요약 대신 안내 문구를 보인다.
- **날짜 넘김 표시**: 시간표 행의 도착·출발, 도착 예정 KPI, "늦어도 출발"이 출발일(로컬 날짜)과 다른 날이면 `HH:mm` 뒤에 `+1일`(N일 뒤면 `+N일`, 전날이면 `−1일`)을 붙인다(`formatClockWithDayOffset`·`formatDayOffset`, 도착 예정 KPI는 단위 자리).
- **숫자 입력**(휴식·머묾): 입력 중 문자열(draft)은 훅이 들고 있다가 **blur·Enter 때** 정규화해 반영한다(`parseMinutesDraft`): 빈 값은 최솟값, 숫자가 아니면("-"·"1e" 등) 이전 값, 소수는 반올림, 범위 밖은 잘라 쓴다. 입력은 원문 문자열이 그대로 오도록 `type="text"` + `inputMode="numeric"`(`pattern="[0-9]*"`)로 둔다.
  - draft는 시작할 때의 기준(설정·경유점 배열 참조, 잠금 여부)과 함께 들고, 기준이 바뀌면(계획 불러오기·경유점 추가/삭제/뒤집기·분석으로 행이 사라짐·잠금 전환) 입력 중 값을 버린다(`resolveTimetableDraft`). 저장(⌘/Ctrl+S·저장 버튼)은 먼저 포커스된 입력을 blur해 입력 중 값을 반영한 뒤 저장한다(`commitFocusedInput`).
- 경로가 없으면 섹션을 보이지 않는다.
- 뷰(`TimetableSectionView.tsx`·`TimetableSettingsView.tsx`·`TimetableTableView.tsx`·`TimetableSummaryView.tsx`)는 로직 없이 props만, 상태·핸들러·표시 분기는 `useTimetableState.ts`("늦어도 출발" 표시 방식은 `LatestDepartureDisplayMode` enum — `HIDDEN`·`AVAILABLE`·`IMPOSSIBLE`).
- 일정(`useRouteScheduleState`, `ui/route/`)은 경로 탭에서 한 번 계산해 시간표 섹션·일조 카드에 props로 내린다. 지도 HUD·프로파일 도크·기상 탭은 같은 훅을 각자 부른다(`ui/map`이 `ui/inspector`에 의존하지 않게 공용 위치에 둔다).

**E. Plus 잠금**

- `PaidFeature.TIMETABLE`을 추가한다. 잠긴 계정에는 섹션 자리에 기존 잠금 뷰(`PaidFeatureLockView`)를 보이고 계산 결과를 노출하지 않는다. 베타 개방 중에는 모두 열린다(F14-B 규칙 그대로).
- 잠긴 상태에서도 저장된 설정은 지우지 않는다(다시 구독하면 그대로).

**F. 테스트**

- `tests/Timetable.test.ts`: 배율·휴식 비례·머묾 누적(리터럴 기대 시각), 기본값, 정규화(범위 밖·길이 불일치·경유점 수 음수·NaN), 빈 입력, 유효하지 않은 출발 시각, Date 범위 끝.
- `tests/TimetableLatestDeparture.test.ts`: 일몰 역산(분 내림·리터럴 기대값), 내린 값과 일출 비교, 박명 이후 출발(다음 날 일몰·`+1일`), 하루 안에 불가, Date 범위 밖.
- `tests/TimetableWaypointSync.test.ts`: 경유점 추가·삭제·뒤집기·초기화 때 `stayMinutes` 동기화, 형상·머묾의 한 번 `set`.
- `tests/TimetablePlanRoundTrip.test.ts`: 계획 저장·불러오기 왕복, 옛 계획(필드 없음) 읽기.
- `tests/TimetableGate.test.ts`: 잠김이면 일조 카드가 기존 시간을 쓰고, 열림이면 시간표 시간을 쓴다. 분석 중 미표시, 가상 등산 경과(길이 0 구간·거리 배열 길이 불일치).
- `tests/TimetableDisplay.test.ts`: 날짜 넘김 표시, 숫자 입력 draft 정규화, 라벨, 표시 방식, 일조 카드 문구.

### F28. 탈출로 분석 (2026-12-08)

경로 위 지점마다 "여기서 그만 내려가려면 어디로, 얼마나 걸리는지"를 보여 준다. 날씨 악화·부상·시간 부족 때 쓸 하산 대안을 계획 단계에서 확인하기 위한 기능이다. 데스크탑·웹 렌더러에 적용한다(모바일은 범위 밖).

**A. 하산 지점 후보 (`collectExitCandidates`, 순수 함수 — `src/shared/domain/route/EscapeRoute.ts`)**

등산로 데이터에 들머리 표시가 따로 없으므로 아래를 하산 지점으로 본다(`ExitKind` enum).

| 종류 | 조건 | 표시 이름 |
| --- | --- | --- |
| `PARKING` | 주차장 POI(`PoiKind.PARKING`)에서 150 m 안의 가장 가까운 그래프 노드 | POI 이름, 없으면 "주차장" |
| `ROUTE_START` · `ROUTE_END` | 현재 경로의 첫·마지막 경유점 노드 중 **고도가 낮은 것** — 그 지점 고도 ≤ 경로 최저 고도 + 100 m | "출발 지점" · "도착 지점" |
| `TRAIL_END` | 차수 1인 그래프 노드(등산로 끝) 중 **고도가 낮은 것** — 그 노드 고도 ≤ 경로 최저 고도 + 100 m (`EXIT_MAX_ABOVE_ROUTE_MIN_METERS`) | 가까운 이름 있는 POI(300 m 안)가 있으면 "○○ 부근 등산로 끝", 없으면 "등산로 끝" |

- 고도 기준(`EXIT_MAX_ABOVE_ROUTE_MIN_METERS = 100`)은 출발·도착 지점과 등산로 끝에 똑같이 쓴다 — 정상에서 끝나는 경로의 도착 지점은 하산 지점이 아니다. 출발·도착 고도와 경로 최저 고도는 경로 분석 결과(프로파일 첫·끝 표본, `stats.minElevation`)에서 얻어 `routeElevations`로 넘긴다. 경로 고도 분석이 실패했으면(`RouteAnalysis.hasElevationFailed` — 0 m로 채워진 값) 세 값을 모두 NaN으로 넘겨 고도 기준 후보(출발·도착·등산로 끝)를 만들지 않는다(주차장만 남는다). 후보가 하나도 없으면 모든 확인 지점이 "하산 지점 없음"이 되어 "근처에서 하산 지점을 찾지 못했습니다"를 보인다.
- `TRAIL_END` 판정에 쓰는 고도는 호출 쪽이 넘긴다(노드 id → 고도 맵. 순수 함수는 DEM을 모른다). 고도를 모르는 노드는 후보에서 뺀다. 차수 1 노드 목록(`listTrailEndNodeIds`)은 호출 쪽이 한 번 구해 표본 고르기와 후보 만들기에 함께 넘긴다.
- 산림청 등산로 조각처럼 다른 길에 붙지 않은 끝점도 차수 1이라 등산로 끝 후보가 될 수 있다 — 고도 기준이 높은 곳의 끝을 거른다.
- 불러온 등산로 영역의 가장자리에서 잘려 생긴 가짜 끝은 후보에서 뺀다: 등산로 타일·화면 영역 불러오기(F17·F24)가 선형을 칸 경계에서 자르는지 구현 때 확인하고, 자른다면 불러온 영역 경계에서 `EXIT_BOUNDARY_MARGIN_METERS = 100` 안의 차수 1 노드는 제외한다(자르지 않는다면 이 규칙은 넣지 않고 스펙에 그 사실을 적는다).
  - **확인 결과: 자르지 않는다 → 경계 규칙은 넣지 않았다.** 타일 생성(`TrailTileBuilder`)은 등산로가 지나는 칸마다 선형 전체를 넣고, 앱(`TrailTileService.mergeTiles`·`ViewportTrailCells`)은 영역과 겹치는 등산로를 통째로 쓰며, Overpass 대체 조회도 `out geom`(영역으로 자르지 않음)이다. 그래서 불러온 영역 **안**의 끝점은 이어지는 길도 함께 불러와 가짜 끝이 생기지 않는다. 영역 밖으로 뻗은 길의 끝은 불러오지 않은 길과 이어질 수 있으나, 실제 OSM 길의 끝이고 대부분 도로(등산로 데이터에 없음)와 만나는 들머리라 그대로 후보로 둔다.
- 후보 이름 규칙: 주차장은 POI 이름(빈 이름이면 "주차장"), 등산로 끝은 300 m(`TRAIL_END_POI_RADIUS_METERS`) 안의 가장 가까운 **이름 있는** POI(종류 무관)로 "○○ 부근 등산로 끝". 경로 고도를 모르면(NaN) 고도 기준 후보를 만들지 않는다. 합칠 때 같은 우선순위끼리는 먼저 나온 후보가 남는다.
- 서로 100 m 안에 있는 후보는 하나로 합친다(우선순위: `PARKING` > `ROUTE_START`/`ROUTE_END` > `TRAIL_END`).

**B. 탈출로 계산 (`findEscapeRoutes`, 순수 함수 — 같은 파일)**

- 확인 지점: 모든 중간 경유점 + 경로를 따라 `ESCAPE_CHECK_INTERVAL_METERS = 500`마다 그 표시에 가장 가까운 **경로 위 노드**. 경로 위 노드는 경로 선형(폴리라인)까지 거리가 `ROUTE_NODE_TOLERANCE_METERS = 5` 안인 그래프 노드이고, 노드를 경로에 투영한 누적 거리 순으로 나열한다. 표시에서 간격의 절반(250 m)보다 먼 노드밖에 없으면 그 표시는 건너뛴다. 확인 지점의 누적 거리는 노드의 투영 위치 기준이다. 출발·도착 지점 자신은 확인 지점에서 뺀다(거리 0).
  - 그래프로 직접 만든 구간(꼭짓점 = 노드)과, 불러온 계획·GPX를 그래프에 다시 붙인 경로(저장 `path`는 분석 프로파일의 20 m 리샘플이라 꼭짓점이 노드가 아니고 경유점에만 nodeId가 붙는다 — `isRouteOnGraph`는 true)를 같은 코드로 다룬다.
  - 경로 주변 노드는 그래프 격자 인덱스(`TrailGraph.grid`, `listGridCellKeysInBounds`)로 선분이 걸치는 칸만 본다(전체 노드를 돌지 않는다). 이웃 선분이 같은 꼭짓점을 함께 잡은 투영은 하나로 합치고, 같은 노드를 다시 지나는 경로(왕복·8자)는 지날 때마다 따로 센다.
  - 같은 노드를 연속 경유점으로 찍은 경우(길이 0 구간)는 하나로 보고 마지막 경유점 번호로 확인 지점을 만든다(바꾸기 때 두 경유점의 머묾을 모두 남긴다). 출발·도착 자리에 겹친 중복 경유점은 확인 지점이 아니다.
- 각 확인 지점에서 그래프 최단 거리(다익스트라, 기존 `MinHeap` 재사용)로 **가장 가까운 하산 지점**과 그 경로(좌표열)·거리를 구한다. 후보 전체를 출발점으로 한 다중 출발 다익스트라 한 번으로 모든 노드의 "가장 가까운 하산 지점"을 구해 확인 지점마다 반복하지 않는다.
- 확인 지점의 탈출 거리는 "경로를 그대로 따라 도착 지점까지 남은 거리"·"출발 지점으로 되돌아가는 거리"와도 비교되도록 `ROUTE_START`/`ROUTE_END`를 후보로 넣는다 — 단 A의 고도 기준을 통과할 때만이다(높은 출발·도착 지점은 하산 지점이 아니다).
- 결과(`EscapeRoute`): 확인 지점(경로상 누적 거리·좌표·경유점 번호 또는 없음), 하산 지점(종류·이름·좌표), 탈출 경로 좌표열, 거리(m).
- **가장 먼 지점**: 탈출 거리가 가장 긴 확인 지점을 `isFarthest`로 표시한다("하산이 가장 먼 지점").
- 그래프에서 하산 지점에 닿지 못하는 확인 지점(후보가 하나도 없을 때 포함)은 결과에 "하산 지점 없음"으로 남긴다.
- 탈출 거리 0인 확인 지점(그 자리가 곧 하산 지점 — 8자 경로가 출발 지점을 다시 지날 때, 중간 경유점이 주차장일 때 등)은 결과에서 뺀다.
- 그래프가 없으면(가져온 GPX·동서트레일처럼 그래프 밖 경로) 빈 결과.
- 구현 메모: 500 m 표시에 가장 가까운 경로 위 노드가 경유점(출발·도착 포함) 자리면 경유점 확인 지점이 맡으므로 그 표시는 건너뛰고, 같은 노드 투영이 두 번 잡히지 않게 한다. 경유점 자리 판정은 노드 id로 한다 — 그 노드 id가 누적 거리 `WAYPOINT_NODE_MATCH_METERS = 50` 안인 경유점의 `nodeId`와 같을 때만 뺀다(다시 붙인 경유점은 노드에서 25 m까지 떨어질 수 있어 거리만으로는 같은 노드가 두 번 나오거나 다른 노드의 표시가 사라진다). 확인 지점은 `legIndex`·`vertexIndex`(투영 위치 직전 꼭짓점 — 선분 끝에 투영되면 그 끝 꼭짓점)를 함께 들어 경로 바꾸기에 쓴다(`collectEscapeCheckpoints`). 다익스트라는 확인 지점 노드가 모두 정해지면 멈춘다. "그래프 밖 경로" 판정은 `isRouteOnGraph`(경유점 2개 이상이 모두 그래프 노드).

**C. 시간·하강 (렌더러, 비동기)**

- 화면에 보이는 탈출로(D의 표 행)마다 기존 `ElevationSampler`로 고도 프로파일을 만들어 누적 상승·하강과 소요 시간(Tobler)을 계산한다. F27 시간표를 쓸 수 있는 계정이면 페이스·짐 배율과 휴식 비율을 같이 적용한다(머묾은 없음).
- 고도를 받는 동안은 거리만 보이고 시간 자리는 "계산 중", 고도를 받지 못한 행은 "고도 없음"(title로 이유 설명 — "하산 지점 없음"·미계산 "—"과 구분).
- `TRAIL_END` 후보 판정용 노드 고도도 같은 샘플러로 구한다. 확인 지점 영역에서 `TRAIL_END_SAMPLE_RADIUS_METERS = 3000` 안의 차수 1 노드만 격자 인덱스로 먼저 거르고(`listNodeIdsInBounds`), 그중 확인 지점들에 가까운 순으로 `MAX_TRAIL_END_SAMPLES = 300`개만 본다.
- 경로·그래프가 바뀌면 다시 계산하고, 진행 중이던 이전 계산 결과는 버린다.
- 구현 메모(`EscapeRouteService`):
  - 재계산 트리거(경로·그래프·POI·잠금·경로 분석 상태)는 `scheduleEscapeAnalysis`로 `ESCAPE_ANALYSIS_DEBOUNCE_MS = 200` 기다렸다 한 번만 계산한다. 경로 분석이 `READY`가 아니면(분석 중) 계산하지 않는다. 조건을 먼저 확인하고 실패할 때만 결과를 비운다.
  - **재계산 건너뛰기**: 같은 경로(경유점 배열 참조)에서 입력 시그니처(확인 지점 키 목록 + 후보 노드·종류·이름 목록)가 이전과 같으면 다시 계산하지 않는다 — 화면 이동(F24)마다 그래프 객체가 새로 만들어져도 표·진행 중인 고도 요청을 그대로 둔다.
  - 취소: `AbortController`는 경로가 바뀔 때만 끊는다. 그래프만 바뀐 재계산(시그니처가 달라 새 결과를 올림)은 진행 중 고도 요청을 끊지 않고, 그 응답은 결과 번호가 달라 표에 쓰지 않는다. 요청 번호(후보 단계)·결과 번호(행별 시간 단계)로 늦게 끝난 계산을 버린다. 경로가 바뀌면 결과 번호도 바로 올려, 새 결과가 나오기 전(하산 지점 찾는 중)에 끝난 이전 경로의 행별 고도 응답(취소 실패 포함)이 새 경로 표에 쓰이지 않게 한다.
  - 행마다 탈출로를 20 m 간격으로 리샘플해 **한 번의** 고도 요청(`sampleElevationValues` — 빠진 점은 null)으로 받고, 빠진 값은 **행별로** 그 행 안의 앞 값(맨 앞이면 처음 나오는 값)으로 채운다(이동 평균 5). 행 전체가 빠지면 그 행만 ERROR, 요청 자체가 실패하면 모든 행 ERROR. 결측이 있었던 행의 결과는 캐시하지 않는다.
  - 캐시(`EscapeRouteCache.escapeRouteCache` — 크기 제한 맵): 등산로 끝 노드 고도(노드 id별, 5000개)와 탈출로 시간·하강(확인 지점·하산 지점·경로 길이별, 500개). 지형 값이라 로그아웃해도 비우지 않는다.
  - 같은 경로에서 다시 계산하는 동안은 이전 표를 그대로 보이고, 고른 행은 같은 확인 지점이 남아 있으면 유지한다. 시간은 Tobler 원값을 두고 표시할 때 시간표 배율을 적용하므로(`resolveEscapeSeconds`) 페이스·짐·휴식만 바뀌면 고도를 다시 받지 않는다.

**D. 화면**

- 경로 탭에 "탈출로" 섹션(시간표 섹션 아래): 확인 지점별 표 — 지점(경유점 번호 배지 또는 "1.45 km 지점") / 하산 지점 이름 / 거리 / 하강 / 시간. "하산이 가장 먼 지점" 행은 경고색 배지로 표시한다. 요약 한 줄: "가장 먼 지점에서 하산까지 1.00 km · 18m".
- 표시 형식은 앱 공용 `Format.ts`를 따른다: 거리 `formatDistance`(1 km 미만 "445 m", 이상 "1.45 km"), 시간 `formatDuration`("18m"·"1h 05m"), 하강 `formatElevation`. 같은 섹션 안에서 형식을 섞지 않는다.
- 행을 고르면(클릭·키보드) 지도에 그 탈출 경로를 점선으로, 하산 지점을 마커로 보이고 화면을 그 경로에 맞춘다. 다시 고르거나 다른 탭·경로 변경 시 지운다. 지도 레이어 id는 `MapLayerId`에 추가한다.
- 고른 행에 "여기서 하산하는 경로로 바꾸기" 버튼: 현재 경로를 그 확인 지점까지만 남기고 탈출 경로를 이어 붙인다(되돌리기 가능 — 기존 경로 변경과 같은 방식, `RouteService.replaceRouteGeometry` 경유). 확인 지점이 경유점이 아니면 그 지점에 경유점을 하나 넣는다. F27 머묾 배열도 같은 규칙으로 따라간다(잘린 경유점의 값은 버리고 새 경유점은 0 — `resizeStayMinutes`).
  - 경로 중간 확인 지점: 노드의 투영 위치에서 구간을 자르고 구간 끝점을 노드 좌표(= 새 경유점 좌표)로 맞춘 뒤 탈출 구간을 잇는다. 투영 직전 꼭짓점이 노드에서 5 m 안이면 그 꼭짓점을 노드 좌표로 바꿔 되돌아가는 꼬리가 생기지 않게 한다. 경유점 확인 지점은 그 경유점까지 남기고, 그래프에 다시 붙인 경유점 좌표가 노드와 다르면 탈출 구간을 경유점 좌표에서 시작한다.
  - 결과는 항상 구간 수 = 경유점 수 − 1, 각 구간의 시작·끝 = 앞·다음 경유점 좌표이고, 바꾼 경로 길이 = 확인 지점까지 거리 + 표의 탈출 거리다.
- 경로가 없거나 그래프 밖 경로면 섹션을 보이지 않는다. 후보가 없으면 "근처에서 하산 지점을 찾지 못했습니다"를 보인다.
- 뷰(`EscapeSectionView.tsx`·`EscapeTableView.tsx`)는 props만, 상태·핸들러는 `useEscapeSectionState.ts`, 행 표시 값·고정 문구는 `EscapeRouteDisplay.ts`(서비스의 실패 토스트 문구 포함 — 문구는 이 파일 한 곳에 둔다).
- 구현 메모:
  - 표시 방식 `EscapeSectionMode` enum(`HIDDEN`·`LOCKED`·`WAITING` 경로 분석 중·`LOADING` 하산 지점 찾는 중·`NO_CHECKPOINT`·`ALL_AT_EXIT`·`NO_EXIT`·`READY`, `resolveEscapeSectionMode`). 후보가 없거나(출발·도착 지점도 고도 기준에서 탈락) 어느 확인 지점도 닿지 못하면 모든 행이 "하산 지점 없음"이라 `NO_EXIT`("근처에서 하산 지점을 찾지 못했습니다")이고, 중간 경유점이 없고 500 m보다 짧은 경로는 확인 지점이 없어 "경로가 짧아 탈출로를 확인할 지점이 없습니다"를 보인다(스펙에 없던 문구). 확인 지점은 있었지만 모두 탈출 거리 0(이미 하산 지점 위)이라 빠졌으면 `ALL_AT_EXIT` "확인할 지점이 모두 하산 지점에 있습니다"로 구분한다(스토어가 결과를 만들 때의 확인 지점 수 `checkpointCount`를 든다).
  - 가장 먼 지점 배지는 `chip--warning` "가장 멂"(title·스크린리더 "하산이 가장 먼 지점")이고 지점 이름 아래 줄에 둔다. 경유점 행의 지점 칸은 번호 배지 + "경유". 하강은 고도를 받는 동안 비워 두고, 시간 자리만 "계산 중".
  - 표는 `table-layout: fixed` + 열 폭 지정(지점 80·거리 56·하강 48·시간 56 px, 하산 지점은 남는 폭)이고 하산 지점 이름은 `display:block` span으로 말줄임(title에 전체 이름) — 내용 폭 336px에서 가로 스크롤이 생기지 않는다(`.escape-table-scroll`은 더 좁을 때만).
  - 행 고르기: 지점 칸 버튼이 고르기를 맡는다(클릭·Enter·Space, `aria-pressed`, `aria-label`에 지점·하산 지점·거리·하강·시간). 행 클릭은 마우스 편의용이고 버튼 안 클릭은 무시한다. 같은 행을 다시 고르면 해제. 고를 때만 화면을 맞춘다(`fitToPath` — 재계산으로는 다시 맞추지 않는다).
  - 지도: 소스 `MapSourceId.ESCAPE_ROUTE`, 레이어 `ESCAPE_ROUTE_LINE`(경로 선 바로 위 점선, `ESCAPE_ROUTE_COLOR` — 섹션 강조색 `--warning-bright` `#EC9A3C`)·`ESCAPE_ROUTE_EXIT`(하산 지점 원, `ESCAPE_EXIT_COLOR` 초록)·`ESCAPE_ROUTE_EXIT_LABEL`(이름) — 원·이름은 등산로 끝점 글자 바로 위(F26 끝점 레이어 순서 유지). `useEscapeRouteHighlight`(MapStageView). 모바일 스타일(`MobileMapStyle`)에서는 탈출로 소스·레이어를 뺀다.
  - 다른 탭으로 옮기거나 산을 해제해 섹션이 사라지면 결과·선택(지도 강조)을 지운다. 경로가 바뀌면 선택을 지운다 — 지도 강조는 결과를 만든 경유점 배열이 지금 경로와 같을 때만 그려(`selectCurrentEscapeRoute`) 디바운스 동안에도 이전 강조가 남지 않는다.
  - **되돌리기**: 앱에 일반 실행 취소 기록이 없고 툴바 "되돌리기"는 마지막 경유점 빼기라, 탈출로로 바꾸기는 바꾸기 전 형상·머묾 배열을 따로 남기고 섹션에 "바꾸기 전 경로로 되돌리기" 버튼을 보인다(`undoEscapeRoute` — `RouteService.captureRouteSnapshot`으로 남긴 스냅숏을 `restoreRouteSnapshot`으로 되살려 sourcePath까지 돌아간다). 바꾼 뒤 경로를 다시 고치면(경유점 배열이 바뀌면) 되돌리기는 사라진다. 다른 탭에 다녀와도 남고, 로그아웃하면 지운다. 바꾸기는 `replaceRouteGeometry` 한 번(형상·머묾 한 번의 `set`)이다. RouteService의 형상 반영 함수(`applyGeometry`·`commitGeometry`)는 비공개로 두고 이 좁은 공개 함수만 쓴다.

**E. Plus 잠금**

- `PaidFeature.ESCAPE_ROUTE`를 추가한다. 잠긴 계정에는 섹션 자리에 잠금 뷰를 보이고 계산하지 않는다(DEM 요청도 하지 않음). 베타 개방 중에는 모두 열린다.
- 라벨 "탈출로 분석", 잠금 설명·Plus 요약 문구(`PLUS_SUMMARY_MESSAGE`)에 추가. 서비스가 계산 시작·경로 바꾸기 때 구독 스토어로 다시 확인한다(미로드는 잠금). 잠기면 이전 결과를 지운다.

**F. 테스트**

- `tests/EscapeRouteCandidates.test.ts`: 종류별 후보, 고도 기준(출발·도착 지점 포함, 높은 도착 지점 제외), 경로 고도를 모를 때(NaN), 고도 모르는 노드 제외, 가까운 후보 합치기·우선순위, 등산로 끝 표본 범위(3 km)·목록 안에서만, (해당하면) 경계 가짜 끝 제외.
- `tests/EscapeRoute.test.ts`: 다중 출발 최단 거리, 확인 지점 간격·경유점 포함, 가장 먼 지점, 닿지 못하는 지점, 후보 없음(모두 하산 지점 없음), 탈출 거리 0 제외(8자 경로), 빈 입력. 20 m 리샘플 경로(노드 간격 111 m·44 m, 2 m 어긋남)에서 확인 지점이 빠지지 않고 투영 거리를 쓰는지, 바꾼 뒤 불변식·꼬리 없음·바꾼 경로 길이 = 표 거리. 같은 노드 연속 경유점.
- `tests/EscapeRouteApply.test.ts`: "여기서 하산하는 경로로 바꾸기" — 경유점 자르기·삽입, 머묾 배열 동기화, 되돌리기. 각 테스트는 바꾸기·되돌리기가 시작한 경로 분석이 끝날 때까지 기다린다.
- `tests/EscapeRouteGate.test.ts`: 잠김이면 계산·DEM 요청 없음.
- `tests/EscapeRouteTiming.test.ts`: 시간 계산(시간표 배율 적용/미적용), 이전 계산 결과 폐기·취소, 행별 결측 채우기·결측 행 캐시 안 함, 그래프만 바뀐 재계산 건너뛰기·요청 유지, 디바운스, 경로 고도 분석 실패 시 NO_EXIT, 표시 형식·행 표시 값(고도 없음·aria-label).
- 공용 fixture `tests/EscapeRouteFixtures.ts`(리샘플 경로·촘촘한 그래프 포함). `tests/BaseMap.test.ts`에 탈출로 레이어 순서·색·모바일 스타일 제외를 더했다. 경계 가짜 끝은 해당 없음 — 대신 타일이 선형을 자르지 않는다는 것을 `EscapeRouteCandidates.test.ts`에서 확인한다. 표시 문구·표시 방식은 `EscapeRouteTiming.test.ts`에 둔다.

### F29. 경사·난이도 정밀 분석 (2026-12-09)

경로의 경사를 "평균·최대" 두 숫자보다 자세히 보여 준다: 경사 구간별 거리 분포, 급경사 구간 목록과 지도 표시, 난이도 등급이 나온 근거, 저장한 다른 계획과의 수치 비교. 데스크탑·웹 렌더러에 적용한다(모바일은 범위 밖). 추가 네트워크 요청은 없다 — 경로 분석이 이미 만든 고도 프로파일과 저장된 계획의 `path`만 쓴다.

**A. 경사 분포 (`computeSlopeDistribution`, 순수 함수 — `src/shared/domain/route/SlopeAnalysis.ts`)**

- 고도 프로파일 차트와 **같은 경사 값·같은 구간 기준**을 쓴다: 프로파일 조각 i(표본 i → i+1)의 경사는 `computeGradeAt(profile, i)`(앞뒤 2표본 창), 구간은 `classifyGrade`(완만 <8% / 보통 8–15% / 가파름 15–25% / 급경사 ≥25%). 차트 색과 분포가 어긋나지 않게 두 함수와 `GradeBand` enum을 shared로 옮긴다(`src/shared/domain/route/Grade.ts`, `src/shared/model/GradeBand.ts` — re-export 없이 import를 모두 고친다). 조각별 경사 배열은 `computeSegmentGrades`로 만들어 차트·분포·급경사 구간이 함께 쓴다.
- 조각마다 길이(표본 거리 차)를 그 조각의 구간·방향에 더한다. 방향은 `SlopeDirection` enum(`UP` — 경사 ≥ 0, `DOWN` — 경사 < 0).
- 결과 `SlopeDistribution`: `totalDistance`와 구간 4개(항상 완만→급경사 순서, 거리가 0이어도 넣는다) 각각의 `upDistance`·`downDistance`·`distance`(합)·`share`(전체 대비 0–1). 길이 0 조각은 건너뛴다. 표본이 2개 미만이거나 전체 거리가 0이면 `null`.

**B. 급경사 구간 (`findSteepSections`, 순수 함수 — 같은 파일)**

- 급경사(`GradeBand.SEVERE`, |경사| ≥ 25%) 조각이 같은 방향으로 이어진 묶음이 급경사 구간이다.
- 같은 방향의 두 묶음 사이 틈이 `STEEP_GAP_MERGE_METERS = 40` 이하면 틈을 포함해 하나로 합친다(DEM 노이즈로 한두 조각이 빠지는 것을 메운다). 방향이 다른 묶음은 합치지 않는다.
- 합친 뒤 길이가 `STEEP_MIN_LENGTH_METERS = 40` 미만이면 버린다.
- 구간 `SteepSection`: `key`(`시작 표본 인덱스`), `startDistance`·`endDistance`·`length`(m), `direction`, `elevationChange`(끝 고도 − 시작 고도, m), `averageGrade`(고도 변화/길이 ×100, 부호 있음 — 구간 순경사), `maxGrade`(구간 안 조각 |경사| 최댓값, % — 차트와 같은 창 경사라 구간 순경사보다 작을 수도 있다), `path`(구간에 든 표본 좌표 — 지도 선).
- 틈 합치기는 최소 길이 버리기보다 먼저 한다 — 각각 40 m 미만인 묶음도 합쳐 40 m 이상이면 남는다.
- 경로 순서대로 돌려준다. 요약 `summarizeSteepSections`: 개수, 오르막 합계 길이, 내리막 합계 길이.

**C. 난이도 근거 (`explainDifficulty`, 순수 함수 — `DifficultyRater.ts`)**

- 지금 난이도는 `부담 지수 = 거리(km) + 누적 상승(m)/100`으로 매긴 등급과 등산로 등급(sac_scale) 하한 중 높은 쪽이다. 이 계산의 중간값을 내보낸다: `effort`, `distanceEffort`(km), `ascentEffort`(상승/100), `effortGrade`, `sacFloorGrade`(sac_scale 없으면 `null`), `grade`(최종), `decidedBy`(`DifficultyFactor` enum — `EFFORT`: 부담 지수 등급이 더 높음, `SAC_SCALE`: 등산로 등급 하한이 더 높음, `BOTH`: 같음. sac_scale이 없으면 `EFFORT`).
- `rateDifficulty`는 `explainDifficulty(...).grade`를 돌려주도록 바꿔 기준이 한 곳에만 있게 한다(등급 결과는 그대로).
- 다음 등급까지 남은 부담 지수(`effortToNextGrade` — 최고 등급이면 `null`)도 함께 준다.

**D. 경로 비교 (`compareRoutes`, 순수 함수 — `src/shared/domain/route/RouteComparison.ts`)**

- 지금 경로와 **저장한 다른 계획 하나**를 수치로 나란히 본다. 비교 계획의 수치는 저장된 `path`(고도 포함)로 프로파일을 만들어(`buildProfile`) `computeRouteStats`·`findSteepSections`로 계산한다 — 고도를 다시 받지 않는다.
- 항목(`RouteComparisonMetric` enum, 이 순서): 거리, 누적 상승, 누적 하강, 최고 고도, 평균 경사, 최대 경사, 예상 시간(Tobler·휴식 제외), 부담 지수, 급경사 거리(오르막+내리막 합).
- 항목마다 `current`·`other`·`difference`(현재 − 비교)를 준다. 난이도 **등급**은 비교하지 않는다(저장된 계획에는 등산로 등급이 없어 공정하지 않다) — 부담 지수로 대신한다.
- `path` 표본이 2개 미만인 계획, `path` 고도가 모두 0인 계획(고도를 받지 못한 채 저장 — `PlanService`의 고도 있음 판정과 같은 `hasPathElevation`)은 비교할 수 없다(`null`). 까닭은 `findRouteComparisonIssue`(`RouteComparisonIssue` enum: `SHORT_PATH`·`NO_ELEVATION`)로 가린다.
- 비교 표의 평균·최대 경사는 `RouteStats` 값(20 m 조각 절대 경사 — KPI와 같은 값)으로, 급경사 표의 구간 경사(순경사)·차트 기준 최대 경사와 정의가 다르다.

**E. 화면**

- 경로 탭 "구간" 섹션 아래, 시간표 위에 "경사 분석" 섹션을 둔다. 표시 방식 `SlopeSectionMode` enum: `HIDDEN`(경로 없음), `LOCKED`, `WAITING`(경로 분석이 READY가 아님 — "고도 분석이 끝나면 경사를 분석합니다."), `NO_ELEVATION`(`hasElevationFailed` — "고도를 받지 못해 경사를 분석할 수 없습니다."), `READY`.
- READY일 때 위에서부터:
  1. **분포**: 구간 4색 가로 막대 한 줄(폭 = `share`, 차트와 같은 `GRADE_BAND_META` 색, `role="img"`와 `aria-label`에 구간별 비율) + 표(구간 · 오르막 · 내리막 · 비율). 거리는 `formatDistance`류 기존 형식, 비율은 정수 %(최대 나머지 방식 — 내림한 뒤 합이 100이 될 때까지 소수부가 큰 구간부터 1씩 더한다, 소수부가 같으면 구간 순서 앞쪽 우선). 급경사 범위 라벨은 `≥ 25%`(경계값은 위 구간 — 차트 범례도 같다).
  2. **급경사 구간**: 요약 한 줄("급경사 3곳 · 오르막 240 m · 내리막 120 m") + 표(위치 "1.24 km 지점" · 방향 · 길이 · 구간 경사 · 고도 변화 — 구간 경사 칸 설명·스크린리더 설명에 "최대 경사(차트 기준)"). 없으면 "급경사(25% 이상) 구간이 없습니다." 행 고르기는 탈출로 표와 같은 방식(지점 칸 버튼, `aria-pressed`, 같은 행 다시 고르면 해제, 고를 때만 `fitToPath`).
  3. **난이도 근거**: "부담 지수 12.4 = 거리 8.2 + 상승 4.2 → 보통", 등산로 등급이 있으면 "등산로 등급 T3 → 어려움 이상", 결정 요인 한 줄("등산로 등급 때문에 어려움입니다." / "거리·상승만으로 보통입니다." / 둘이 같으면 "거리·상승과 등산로 등급이 모두 보통입니다."), 다음 등급까지("부담 지수 3.6 더하면 어려움"). 거리·상승 몫과 부담 지수는 각각 소수 1자리로 반올림해 보이고, 표시한 두 몫의 합이 표시한 부담 지수와 다르면 "=" 대신 "≈"를 쓴다. 다음 등급까지는 0.1 단위로 올림한다("0.0 더하면"이 나오지 않게).
  4. **경로 비교**: "비교할 계획" 선택 상자(저장 계획 목록에서 지금 계획 `planId`를 뺀 것, 첫 항목 "선택 안 함"). 고르면 표(항목 · 현재 · 비교 · 차이 — 차이는 부호 붙임, 표시 값이 0이면 "—", 평균·최대 경사 차이는 "%p"). 고른 계획을 비교할 수 없으면 표 대신 까닭 문구("이 계획은 경로가 짧아 비교할 수 없습니다." / "이 계획은 고도 정보가 없어 비교할 수 없습니다."). 저장한 다른 계획이 없으면 선택 상자 대신 "저장한 다른 계획이 없습니다." 고른 계획이 목록에서 사라지면 선택을 푼다. 선택은 저장하지 않는다(화면 상태).
- 지도:
  - 섹션이 READY인 동안 급경사 구간 전체를 경로 선 위에 급경사 색 굵은 선으로 겹쳐 그린다(`MapSourceId.STEEP_SECTIONS`, 레이어 `STEEP_SECTION_LINE`). 고른 구간은 더 굵게(`STEEP_SECTION_SELECTED_LINE`, 속성 `selected`).
  - 비교 계획을 고르면 그 경로를 얇은 점선으로 그린다(`MapSourceId.COMPARE_ROUTE`, 레이어 `COMPARE_ROUTE_LINE`, 경로 선 아래, 색 `COMPARE_ROUTE_COLOR` — 중립 회청색). 고를 때 화면을 맞추지 않는다.
  - 섹션이 사라지거나(다른 탭·산 해제·잠김) 경로가 바뀌어 다시 분석 중이면 지운다. 모바일 지도 스타일에는 넣지 않는다.
- 화면 상태(고른 급경사 구간 key, 비교 계획 id)는 `SlopeAnalysisStore`에 둔다. 프로파일이 다시 만들어져 급경사 구간 목록이 새로 계산되면 고른 구간을 푼다. 화면·지도에는 지금 구간 목록에 있는 key·지금 계획 목록에 있는 계획만 선택으로 쓰고(`reconcileSlopeSelection`), 잠기거나 경로가 없어지면 둘 다 지운다.
- 분포·급경사·난이도·비교 계산은 `useMemo`로 프로파일이 바뀔 때만 한다(프로파일은 20 m 표본이라 수천 개 수준 — 디바운스·워커 불필요).

**F. Plus 잠금**

- `PaidFeature.SLOPE_ANALYSIS`를 추가한다. 잠긴 계정에는 섹션 자리에 잠금 뷰를 보이고 지도에도 그리지 않는다. 베타 개방 중에는 모두 열린다.
- 라벨 "경사·난이도 분석", 잠금 설명·Plus 요약 문구(`PLUS_SUMMARY_MESSAGE`)에 추가.
- 기존 무료 수치(KPI의 평균·최대 경사, 난이도 칩, 프로파일 차트 색)는 그대로 무료다.

**G. 테스트**

- `tests/SlopeDistribution.test.ts`: 구간·방향별 거리(리터럴 기대값), share 합 1, 경계값(정확히 8·15·25%), 길이 0 조각, 표본 부족·거리 0 → null, 차트(`buildChartGeometry`)와 같은 구간 판정.
- `tests/SteepSections.test.ts`: 묶음 찾기, 틈 합치기(40 m 이하 합침·초과 분리), 방향이 다르면 분리, 최소 길이 미만 버림, 필드 값(평균·최대 경사·고도 변화·path), 요약, 급경사 없음.
- `tests/DifficultyExplain.test.ts`: 중간값, 결정 요인 3가지, sac_scale 없음, 다음 등급까지, 최고 등급, `rateDifficulty`와 결과 일치(기존 `DifficultyRater` 테스트 유지).
- `tests/RouteComparison.test.ts`: 항목 순서·값·차이, path 부족 → null.
- `tests/SlopeDisplay.test.ts`: 표시 문구(분포 비율 합 100, 급경사 요약·행, 난이도 근거 문장, 비교 차이 부호·단위), 섹션 표시 방식 판정.
- `tests/BaseMap.test.ts`: 새 레이어 순서·색·모바일 스타일 제외.

**구현 결정 (2026-12-09)**

- `buildProfile`은 `compareRoutes`가 shared에서 쓰도록 `src/shared/domain/route/ProfileBuilder.ts`로 옮겼다(renderer `ProfileMath`에서 빼고 import를 고침).
- `effortToNextGrade`는 **최종 등급**의 다음 등급 하한까지 남은 부담 지수다(등산로 등급으로 정해진 경우에도 "부담 지수가 얼마나 늘면 등급이 오르는지"). 문장에 쓸 다음 등급을 `nextGrade` 필드로 함께 준다. 부담 지수 식은 `computeEffort`로 내보내 비교에서도 쓴다.
- 표시 방식은 `WAITING`(경로 분석 중)을 `NO_ELEVATION`보다 먼저 본다. "경로 있음"은 `legs.length > 0`.
- 분포 표의 구간 칸은 이름(완만·보통·가파름·급경사) 옆에 차트 범례와 같은 범위(`GRADE_BAND_META.label`)를 붙인다. 급경사 표의 최대 경사(차트 기준)는 구간 경사 칸 설명(title)과 스크린리더 설명에 넣는다.
- 지도 레이어 순서: 비교 경로 점선은 경로 테두리 바로 아래, 급경사 선·고른 급경사 선은 경로 선 바로 위이자 탈출로 점선(F28) 아래.
- 급경사 표와 탈출로 표는 행 고르기 표 공용 클래스(`selectable-table*`)와 행 클래스 함수(`src/renderer/util/SelectableTable.ts`)를 함께 쓴다. `formatCheckpointLabel`("1.24 km 지점")은 `Format.ts`로 옮겨 F28·F29가 함께 쓴다.

**범위 밖**: 프로파일 차트에 고른 급경사 구간 강조, 비교 계획 여러 개, 비교 계획의 경사 분포 나란히 보기, 경사 방위(사면 방향)·눈사태 위험, 모바일.

### F30. 다일 산행·종주 계획 (2026-12-09)

중간 경유점을 "숙박 지점"으로 표시하면 그 지점에서 일정이 끊겨 다음 날 아침 다시 출발한다. 숙박 지점이 N개면 N+1일 산행이다. 시간표(F27) 위에 얹는 기능이며 데스크탑·웹 렌더러에 적용한다(모바일은 범위 밖).

**A. 설정 (`TimetableSettings.overnights`, 계획에 함께 저장)**

- 선택 필드 `overnights?: (string | null)[]` — 경유점 순서와 같은 길이. `null`은 숙박 아님, 문자열은 **다음 날 출발 시각 "HH:mm"**(24시간, 두 자리). 기본 시각 `DEFAULT_OVERNIGHT_DEPARTURE = '07:00'`.
- 정규화(`normalizeTimetableSettings`): 필드가 없으면(옛 계획) 모두 null. "HH:mm"이 아니거나 범위 밖(시 0–23, 분 0–59)이면 null. 길이는 경유점 수에 맞춘다(모자란 자리 null, 남는 자리 버림). 첫·마지막 자리는 늘 null. 정규화 결과에는 늘 `overnights`가 들어 있다.
- 경유점 추가·삭제·뒤집기·초기화·탈출로 바꾸기/되돌리기 때 `stayMinutes`와 같은 자리를 따라 움직인다. 머묾·숙박 배열을 `TimetableWaypointSlots`로 묶어 `appendWaypointSlots`·`removeWaypointSlotsAt`·`reverseWaypointSlots`·`resizeWaypointSlots`가 두 배열에 같은 자리 변환을 함께 적용한다(빈 자리는 머묾 0·숙박 null). `RouteService`·탈출로 형상(`buildEscapeGeometry`의 `slots`)·되돌리기 스냅숏(`RouteSnapshot.slots`)이 모두 이 묶음을 쓰고, 형상과 함께 한 번의 `set`으로 바뀐다.
- 저장 형식: 기존 계획 JSON의 `timetable` 안 선택 필드라 서버 스키마 변경 없음. 옛 버전 앱의 검증기(`normalizeTimetableSettings`)는 아는 필드만 골라 새 객체를 만드므로 숙박 필드를 만나도 계획을 거부하지 않는다(옛 앱이 다시 저장하면 숙박은 빠진다).

**B. 계산 (`buildTimetable`)**

- 숙박 지점 i: 도착은 평소대로. 출발은 **표시 도착 시각(분 반올림)의 로컬 날짜 + 1일의 "HH:mm"**(`computeOvernightDepartureMs` — `new Date(y, m, d + 1, hh, mm)`로 월말·DST 처리, 실행 환경 로컬 시간대). 자정을 넘겨 도착했으면 그 도착일의 다음 날이다. 숙박 지점의 `stayMinutes`는 쓰지 않는다(행의 머묾도 0).
- 행에 `day`(그 경유점에 **도착하는** 일차, 출발점은 1)·`isOvernight`를 더한다. 행의 `elapsedSeconds`·`departureElapsedSeconds`는 벽시계 경과(숙박 대기 포함)다.
- `days: TimetableDay[]` — 일차마다 `day`·`startIndex`·`endIndex`·`departure`·`arrival`(분 반올림 ISO)·`distance`·`movingSeconds`·`restSeconds`·`staySeconds`·`totalSeconds`(그 날 출발부터 마지막 지점 도착까지, 숙박 대기 제외). 숙박이 없으면 1개.
- `totals`: `movingSeconds`·`restSeconds`·`staySeconds`(전 일정 합, 숙박 대기 제외), `activeSeconds`(셋의 합), `elapsedSeconds`(벽시계 경과, 숙박 대기 포함). `totalSeconds`는 없앴다.
- 사용처: 가상 등산 HUD 경과·전체 시간(`elapsedSeconds`), 장면 시각·프로파일 hover ETA(`resolveRouteElapsed` — 숙박 지점에서 다음 날 아침으로 넘어간다). 일조 카드·"늦어도 출발"·기상 탭 산행 시간대는 `RouteSchedule.durationSeconds` = **1일차 소요**(`days[0].totalSeconds` — 숙박이 없으면 전체 소요와 같아 기존 결과 그대로).
- 일차별 일몰 확인(`computeDaySunsetChecks`, `TimetableDaylight.ts`): 일차마다 그 날 출발 시각·그 날 소요로 기존 `planDaylightSafely`를 다시 써서 일몰·여유(분)·일몰 후 도착 여부를 낸다. 위치는 일조 카드와 같은 산 정상 좌표. 구할 수 없으면 null. 숙박이 있을 때만 계산한다(`RouteSchedule.daySunsets`).
- 도착·다음 날 출발 시각이 Date 범위를 벗어나면 예외 없이 빈 결과(`EMPTY_TIMETABLE`).

**C. 화면 (경로 탭 시간표 섹션)**

- 표에 "숙박" 열을 더한다(경유점 / 도착 / 숙박 / 머묾 / 출발 / 누적). 중간 경유점 행에 체크박스, 켜면(기본 07:00) 머묾 입력 자리에 다음 날 출발 시각 입력(`type="time"` — 완성된 값만 change로 와서 draft 없이 바로 반영, 형식이 틀리면 무시)이 나오고, 출발 칸은 `formatClockWithDayOffset`으로 "+1일"과 다음 날 시각을 보인다. 가로 스크롤 래퍼는 그대로.
- 숙박이 있으면 표를 일차별 `<tbody>`로 묶고 머리 행 "1일차 · 8.20 km · 5h 10m"(거리·그 날 소요 — 기존 `formatDistance`·`formatDuration` 형식), 그 날 도착이 일몰보다 늦으면 "일몰 후 도착"(설명에 "일몰 HH:mm보다 N 늦게 도착합니다")을 붙인다. 숙박 지점 행은 도착한 날 묶음에 들어간다.
- 요약: 숙박이 있으면 KPI "전체 일정 N일 / 걷는 시간(`activeSeconds`, 휴식·머묾 포함) / 도착 예정(최종, +N일)". "늦어도 출발" 기준 문구는 "1일차 기준 · 일몰 30분 전 도착 기준", 하루 안에 마칠 수 없다는 경고 본문 앞에도 "1일차 기준:"을 붙인다. 숙박이 없으면 기존 화면 그대로.
- 일조 카드 산행 막대 설명: 숙박이 있으면 "(1일차 기준 · 휴식·머묾 포함)".
- 숙박 토글·시각 입력 상태는 `useTimetableOvernightState.ts`, 행 뷰는 `TimetableRowView.tsx`로 나눴다. 문구·묶기 함수는 `TimetableDisplay.ts`(`formatDayHeader`·`groupTimetableRowsByDay`·`describeLatestDepartureBasis`·`describeDaylightDurationNote` 등).

**D. Plus 잠금**

- `PaidFeature.MULTI_DAY`("다일 산행 계획")를 추가하고 잠금 설명·`PLUS_SUMMARY_MESSAGE`에 넣었다. 시간표가 열려 있어도 MULTI_DAY가 잠겼으면 숙박 열에 잠금 버튼(누르면 구독 화면 — 비로그인이면 로그인 창)을 보이고, 저장된 `overnights`는 지우지 않되 계산에는 쓰지 않는다(`buildScheduleTimetable`이 `overnights: []`로 계산 — 가상 등산 장면 시각도 같은 규칙). 베타 개방 중에는 모두 열린다.

**E. 테스트**

- `tests/MultiDayTimetable.test.ts`: 형식·정규화, `setOvernightAt`, 다음 날 계산(월말·연말·자정 넘김), 숙박 1곳·2곳 리터럴 시각, 숙박 지점 머묾 무시, 일차 합계·`activeSeconds`/`elapsedSeconds`, 숙박 없음이면 기존과 같음, 가상 등산 경과, Date 범위 끝.
- `tests/MultiDayWaypointSync.test.ts`: 자리 배열 순수 함수, 경유점 추가·삭제·되돌리기·뒤집기·초기화·탈출로 바꾸기/되돌리기 동기화, 한 번의 `set`.
- `tests/MultiDayPlanRoundTrip.test.ts`: 검증·정규화, 옛 계획, 모르는 필드 무시, 기기 JSON·서버 저장 왕복.
- `tests/MultiDayGate.test.ts`: MULTI_DAY 잠금(계산 제외)·라벨, 1일차 기준 일조·늦어도 출발, 일차별 일몰 판정, 표시 문구·일차 묶기.
- 시간표 테스트는 로컬 날짜 생성자(`new Date(2026, 4, 1, 6, 0)`)로 기대 시각을 만들어 시간대와 관계없이 같다.

**범위 밖**: 숙박 지점 종류(대피소·야영장) 고르기, 일차별 기상 예보, 일차별 지도 색 구분, 모바일 앱 표시, 3일 이상 일조 카드 여러 장(일조 카드는 1일차만).

### F31. 계획 공유(링크)·수정 권한 (2026-12-09)

저장한 내 계획을 링크로 공유한다. **보기 링크**는 로그인 없이 읽기 전용으로 보고, 별도의 **수정 링크**로 들어와 로그인한 사람은 편집자가 되어 그 계획을 저장(덮어쓰기)할 수 있다. 실시간 공동 편집이 아니다 — **나중 저장이 덮어쓴다**. 링크 만들기는 Plus 전용(`PaidFeature.PLAN_SHARE` "계획 공유", 베타 개방 중에는 모두 — 서버도 강제), 링크로 보기·수정하기는 무료다. 웹은 링크 열기·만들기, 데스크탑은 만들기만(링크는 웹 주소), 모바일은 범위 밖.

**A. 서버 (`supabase/migrations/0005_PlanShares.sql`, 0001~0003 뒤, 멱등)**

- `public.plan_shares`: `id`(uuid), `owner_id`·`plan_id` → `plans (user_id, id)` **on delete cascade**, `unique (owner_id, plan_id)`, `view_token`·`edit_token`(unique, null = 꺼짐, check `^[0-9a-f]{64}$`), `created_at`·`updated_at`. `public.plan_share_editors`: `(share_id, user_id)` pk, 둘 다 cascade, `joined_at`.
- 두 테이블 모두 RLS를 켜고 **정책 없음 + anon·authenticated 테이블 권한 없음**. 접근은 security definer 함수로만(모두 `search_path = ''`, 스키마 한정 이름, `revoke all … from public, anon, authenticated` 후 필요한 역할에만 `execute`):

| 함수 | 역할 | 동작 |
| --- | --- | --- |
| `ridgeline_get_plan_share(p_plan_id)` | authenticated | 내 계획의 `view_token`·`edit_token`·`editor_count`. 없으면 빈 결과 |
| `ridgeline_set_plan_share(p_plan_id, p_view, p_edit, p_rotate_edit = false)` | authenticated(주인) | 내 계획이 아니면 `RIDGELINE_SHARE_FORBIDDEN`. 지금 공유 행을 `for update`로 읽고, **새로 켜는 것이 있을 때만** `ridgeline_is_subscriber(auth.uid()) or ridgeline_is_beta_open()`이 아니면 `RIDGELINE_SUBSCRIPTION_REQUIRED`. 새로 켜기 = (보기를 원함 + 지금 보기 토큰 null) 또는 (수정을 원함 + 지금 수정 토큰 null) 또는 rotate, 행이 없으면 원하는 링크는 모두 새로 켜기. 끄기(하나만 끄기 포함)·켜져 있는 링크 유지는 검사하지 않는다 — 구독이 끝난 주인도 링크를 하나씩 끌 수 있다. 켜면 토큰이 없을 때만 새로 만들고, 끄면 null. 수정을 끄거나 rotate면 편집자 전부 삭제(+rotate면 새 토큰). 둘 다 끄면 행 삭제·빈 결과. 결과는 위와 같은 형태 |
| `ridgeline_open_shared_plan(p_token, p_join = false)` | **anon**·authenticated | 형식이 틀린·없는·꺼진 토큰은 모두 같은 빈 결과. 보기 토큰 → `view`. 수정 토큰 → 비로그인 `view` + `needs_login`. 로그인했고 이미 편집자면 `p_join`과 관계없이 `edit`. 아직 편집자가 아니면 **링크를 연 것만으로는 등록하지 않는다(옵트인)**: `p_join = false`면 `view` + `can_join`, `p_join = true`일 때만 편집자 등록 후 `edit`(20명이면 `view` + `is_editor_full`). 주인 본인은 등록하지 않고 `edit` + `is_owner`. 돌려주는 것은 `data`·`updated_at`·`role`·`needs_login`·`is_editor_full`·`is_owner`·`can_join`뿐(owner_id·다른 토큰·편집자 정보 없음). 옛 시그니처 `(text)`는 `drop function if exists`로 지운다 |
| `ridgeline_save_shared_plan(p_token, p_data)` | authenticated(편집자·주인) | 공유 행을 `for share`로 잠그고 읽는다(그 사이 끄기·rotate가 끝났으면 토큰이 맞지 않아 거부, 저장 중에 들어온 끄기·rotate는 저장 뒤에 처리). 편집자·주인이 아니면 `RIDGELINE_SHARE_FORBIDDEN`. `p_data`가 계획 모양(객체 + `name` 문자열·`mountain` 객체·`path`·`waypoints` 배열)이 아니면 SQLSTATE 22023 `RIDGELINE_INVALID_PLAN`. `id`는 원래 plan_id로, `updatedAt`은 서버 시각(`to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`)으로 덮어쓰고 `createdAt`은 저장돼 있던 값을 지킨다. `updated_at = now()`, 4 MB check 그대로. 새 `updated_at` 반환 |
| `ridgeline_list_shared_plans()` | authenticated | 내가 편집자인 공유의 **요약만**: `edit_token`·`plan_name`·`mountain_name`(각 `left(…, 200)`, 문자열이 아니면 null)·`updated_at` (최근 수정순 50개). 계획 전체는 열 때 받는다. 결과 열이 바뀌어 `drop function if exists` 후 만든다 |
| `ridgeline_leave_shared_plan(p_token)` | authenticated | 내 편집자 등록 삭제 (없으면 아무 일 없음) |

- 토큰: `replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`(64자 hex, 내부 함수 `ridgeline_new_share_token` — grant 없음). 편집자 등록은 공유 행을 `for update`로 잠그고 토큰을 다시 확인한 뒤 센다(동시 등록이 20명을 넘지 않게, 그 사이 rotate면 빈 결과).
- 오류 코드는 SQLSTATE P0001 + 메시지(기존 `RIDGELINE_LIMIT_EXCEEDED`와 같은 규칙). 클라이언트 `CloudErrorKind.SUBSCRIPTION_REQUIRED`·`SHARE_FORBIDDEN`으로 분류해 한글 문구로 보인다. 토큰은 오류·로그에 넣지 않는다.
- plans의 RLS·트리거는 바꾸지 않는다. 편집자 저장은 update만 하므로 주인의 계획 수 한도와 관계없다.

**B. 클라이언트**

- 공유 주소: `<기준 주소>#share=<토큰>` — 토큰은 **URL 프래그먼트**(서버 로그·리퍼러에 남지 않음). 기준 주소는 `HikeApi.getPlanShareBaseUrl()`: 웹은 현재 앱 주소, 데스크탑은 `VITE_PUBLIC_SITE_URL`(`resolvePublicSiteBase`), 모바일 null. 만들기·읽기·지우기는 `src/shared/share/PlanShareLink.ts`(형식이 틀린 토큰 거부).
- 링크 열기(웹만 — `HikeApi.canOpenPlanShareLinks()`): 본 화면 마운트(세션 확인 뒤)와 `hashchange`에서 `#share=`를 읽어 **어느 경우든 곧바로** `history.replaceState`로 지우고 `ridgeline_open_shared_plan(p_join = false)`을 부른다. 첫 로드는 바로 열고, 앱을 쓰는 중 `hashchange`면 지금 경로에 경유점이 하나라도 있을 때 확인 대화상자("공유받은 계획을 열면 지금 작성 중인 경로가 사라집니다. 열까요?", `window.confirm`)를 먼저 띄운다(취소하면 열지 않는다). 응답을 기다리는 사이 다른 계획(불러오기·GPX·동서트레일·다른 공유 링크)을 열었거나 산을 바꿔 경로를 비웠으면 늦게 온 응답은 버린다(`RouteLoadGeneration` 요청 순번). 받은 `data`는 `validateRoutePlan`(+ id 형식)으로 검증·정규화(`PlanShareCodec`)한 뒤 기존 계획 불러오기와 같은 경로(`loadFixedRoute`)로 연다. 실패(없는·꺼진 링크, 형식, 검증 실패)는 "공유 링크를 열 수 없습니다. 링크가 꺼졌거나 잘못됐습니다."
- 공유 상태 스토어(`PlanShareStore.current`): `token`·`role`(`PlanShareRole` VIEW/EDIT)·`needsLogin`·`isEditorFull`·`isOwner`·`canJoin`·`planId`·`updatedAt`. 다른 계획 불러오기·GPX·동서트레일(`loadFixedRoute`), 산 바꾸기(경로 리셋), 로그아웃·계정 전환(`resetUserData`)에서 지운다.
- **공유받은 계획은 경로의 `planId`를 비워 두고 연다** — 내 계획 저장소(`plans`)에 공유 계획 id로 쓰는 일이 구조적으로 없다(주인이 자기 링크를 열면 `isOwner` → 평소처럼 planId를 두고 연다).
- 공유받은 계획을 열 때는 **최근 본 산(`recent_mountains`)에 기록하지 않는다** — `loadFixedRoute`의 `shouldRecordRecent` → `selectMountain({ shouldRecordRecent })` → `recordRecentMountain`을 건너뛴다. 주인이 자기 링크를 열면 기록한다.
- 툴바 "초기화"(경로 지우기)는 지도 위 경로만 비우고 **공유 상태는 그대로 둔다** — 같은 공유 계획에 새로 그려 저장할 수 있다(의도). 공유 상태는 다른 계획을 열거나 산을 바꾸거나 로그아웃할 때 지워진다.
- 저장(⌘/Ctrl+S·저장 버튼, `resolvePlanSaveTarget`): 수정 가능 → `ridgeline_save_shared_plan`(로그인 필요, 권한이 없어졌으면 읽기 전용으로 바꾸고 안내), 읽기 전용 → 새 id로 내 계획에 복사(기존 저장 흐름·한도·로그인 요구 그대로, 복사하면 공유 상태를 지운다), 주인·공유 아님 → 평소 저장. 경로 편집은 읽기 전용에서도 막지 않는다(가상 등산·분석을 자유롭게).
- 배너(경로 탭 맨 위, `PlanShareBannerKind`): VIEW_ONLY "공유받은 계획 · 읽기 전용" + "내 계획으로 복사" / LOGIN_TO_EDIT "로그인하면 이 계획을 수정할 수 있습니다" + 로그인 / CAN_JOIN "이 계획을 함께 수정할 수 있습니다" + "수정 참여"(`joinCurrentPlanShare` — `p_join = true`로 다시 불러 편집자로 등록하고 EDITABLE이 된다, 지도는 그대로) + "내 계획으로 복사" / EDITOR_FULL "편집자가 가득 찼습니다(20명). 읽기 전용으로 엽니다." / EDITABLE "공유받은 계획 · 수정 가능 — 저장하면 모두에게 반영됩니다(나중 저장이 덮어씁니다)".
- 로그인 뒤: 웹 로그인은 페이지를 떠나므로 배너의 "로그인"이 수정 링크 토큰을 저장 시각과 함께 이 탭의 sessionStorage 표지(`trail-studio.plan-share-pending.v1`, `PlanSharePending` — `{ token, savedAt }`)에 남기고, 돌아온 뒤 **로그인 상태일 때만** 한 번 꺼내 다시 연다. 표지는 로그인 창을 닫거나 취소할 때(`dismissLoginDialog`), 다른 계획을 열 때(`loadFixedRoute`), 페이지 이동 없이 로그인했을 때 지우고, **10분이 지난 표지는 버린다**. 페이지 이동 없는 비로그인 → 로그인 전환(`onGuestSignIn`)이면 지금 연 링크를 다시 불러 권한만 갱신한다(지도는 그대로). **어느 경우든 자동으로 편집자 등록하지 않는다** — 이미 편집자면 수정 가능, 아니면 CAN_JOIN 배너로 돌아온다.
- 링크 만들기: 저장 계획 목록 각 행의 링크 아이콘, 경로 탭 "공유"(지금 경로가 내 저장 계획일 때만) → `PlanShareDialogView`(`usePlanShareDialogState`): 보기 링크·수정 링크 토글 + 주소 + 복사(`navigator.clipboard`, 실패하면 주소 칸을 선택해 직접 복사 안내), "편집자 N명", "수정 링크 새로 만들기"(확인 단계 — 기존 편집자 모두 해제), 안내 "링크를 아는 사람은 누구나 볼 수 있습니다. 수정 링크는 믿는 사람에게만 보내세요." 비로그인 → 로그인 창, 저장 안 된 계획 → "먼저 계획을 저장해 주세요." Plus 잠김이면 `PaidFeatureLockView`를 보이고 **켜기만** 막는다(켜진 링크 끄기는 된다 — 서버와 같은 규칙). 데스크탑에 `VITE_PUBLIC_SITE_URL`이 없으면 주소 대신 안내.
- 공유받은 목록: 저장된 계획 섹션 아래 "공유받은 계획"(로그인 때만, `ridgeline_list_shared_plans` — 요약: 계획 이름·산 이름·수정 시각, 이름이 없으면 "이름 없는 계획"·"산 정보 없음") — 누르면 그 수정 링크로 열고(서버 최신 내용·권한 — 이미 편집자이므로 수정 가능), "나가기"로 `ridgeline_leave_shared_plan`.
- **손상된 계획**: 편집자는 계획 모양만 맞춘 data를 저장할 수 있으므로, 주인의 서버 계획 중 `validateRoutePlan`을 통과하지 못한 행은 행 `id` 열로 모아(`CloudPlanRepository.readRows` → `CloudPlanLibrary.list().corruptedIds`, id 형식이 틀린 행은 빠진다) 저장된 계획 아래 "손상된 계획 N개" 묶음에 보인다 — 안내 "내용을 읽을 수 없는 계획입니다. 삭제하거나 공유를 끌 수 있습니다.", 줄마다 "공유 끄기"(`ridgeline_set_plan_share`를 두 링크 모두 끔으로 — 구독이 없어도 된다)와 "삭제"(한 번 더 눌러 확인). 열 수는 없다. 서버 계획만 해당하고 기기 저장소(로그인 전·데스크탑 파일) 동작은 그대로다. 데스크탑에서도 보인다(주소의 `#share=`를 여는 것이 아니라 rpc로 연다).
- RPC는 `PlanShareRepository`(앱 인스턴스는 `PlanShareAccess` — 로그인 전에는 anon 키)로 모으고, 응답은 `PlanShareCodec`으로 형식 검증한다(깨지면 UNKNOWN). renderer가 Supabase를 직접 부르므로 IPC 계약은 없다.

**C. 보안 결정**: 토큰은 프래그먼트에만 두고 연 뒤 주소에서 지운다(새로 고침·주소 복사로 다시 퍼지지 않게). 편집자 신원은 어떤 함수도 돌려주지 않는다(주인에게도 인원 수만). 편집자 등록은 옵트인("수정 참여")이다 — 수정 링크를 열거나 로그인한 것만으로는 편집자 수·공유받은 목록에 들어가지 않는다. Plus는 서버에서 강제한다(새로 켜기만). **이미 켠 링크는 구독·베타가 끝나도 계속 열리고, 주인은 언제든 링크를 끌 수 있다(의도)** — 공유받은 사람의 링크가 주인의 결제 상태로 갑자기 끊기지 않게. 받은 `data`는 신뢰하지 않고 `validateRoutePlan`으로 정규화한다. 서버는 저장 때 계획 모양을 확인하고 id·updatedAt을 덮어쓰고 createdAt을 지켜 다른 계획을 건드리거나 시각을 꾸밀 수 없게 한다. 공유받은 목록은 요약만 돌려준다(편집자 50개 공유의 전체 data를 한 번에 내려받지 않게). 공유받은 계획은 내 최근 본 산에 남기지 않는다. "없음"은 모두 같은 빈 결과다. 크기 상한은 plans의 4 MB 그대로이고 토큰 비교의 시간 일정화는 하지 않는다(64자 무작위 토큰 — 인덱스 조회). 요청 수 제한은 앱에서 하지 않는다(ServerSetup 13절 — 필요하면 게이트웨이에서).

**D. 테스트**: `PlanShareLink`(주소·형식), `PlanShareCodec`(응답 검증·`validateRoutePlan`·`can_join`·요약 목록·rpc 이름과 인자(`p_join`)·오류 분류), `PlanShareFlow`(열기·저장 분기·리셋·로그인 뒤 갱신(자동 등록 없음)·수정 참여·최근 본 산 기록 안 함·늦은 응답 버림·hashchange 확인·잠금·새로 켜기 판정(서버와 같은 규칙)·손상된 계획(공유 끄기)·주소 읽기·표지(10분 만료)·배너 판정), `CloudRepository`(행 id로 손상된 계획 모으기), `PlanShareMigration`(정적 검사: 함수마다 search_path·revoke·grant, anon은 열기 하나(`(text, boolean)`), 반환 열에 식별 정보 없음, 새로 켜기만 구독 검사·행 잠금, 옵트인 등록, 저장의 모양 검사·서버 시각·createdAt 보존·`for share`, 목록 요약).

**범위 밖**: 실시간 공동 편집, 충돌 감지(나중 저장이 덮어씀), 편집자별 내보내기, 이메일 초대, 편집자 목록·개별 해제, 데스크탑·모바일에서 `#share=` 링크 열기, 링크 만료 기한, 요청 수 제한(게이트웨이 몫). **주인은 목록을 새로 고쳐야 편집자의 변경을 본다** — 저장 계획 목록에서 계획을 열 때 그 한 행을 서버에서 다시 읽지 않는다(게이트웨이에 행 하나를 골라 읽는 조회가 없어, 열 때마다 전체 목록을 다시 읽는 대신 범위 밖으로 둔다).


### F32. 오프라인 지도 팩 (모바일, 2026-12-09)

모바일 앱에서 계획 하나의 경로 주변 지도(OpenFreeMap 벡터 타일 줌 10–14, 음영·지형 DEM 줌 10–12, 라틴 글리프)와 계획 복사본을 기기에 받아 통신 없이 쓴다. **Plus 전용**(`PaidFeature.OFFLINE_PACK` "오프라인 지도", 베타 개방 중에는 모두 — 앱에서만 잠금, 서버 변경 없음). 범위는 경로 양쪽 2 km, 팩 하나 2,000장 상한(넘으면 최대 줌을 낮춘다). 위성영상·등산로·POI·날씨는 넣지 않는다. 오프라인이면 위성 대신 일반 지도를 보이고, 계획 탭은 팩에 든 계획을 보인다. 다른 계정의 팩은 보이지 않고, 설정에서 로그아웃하면 팩을 모두 지운다. 데스크탑·웹 지도 스타일과 HikeApi는 바꾸지 않는다(공용 변경은 `MapStyle`의 상수 export, `PaidFeature`·잠금 문구뿐).

상세(팩 내용·저장 레이아웃·내려받기·`trailpack://` 프로토콜·화면·계정·테스트·범위 밖)는 `docs/MobileSpec.md` 17절.

### F33. 모바일 웹: 인기 코스 미리 보기 (2026-12-11)

홍보 링크로 폰에서 들어온 사람에게 데스크탑 화면을 줄여 보여 주지 않고, **"인기 코스를 골라 가상 등산을 보는" 한 가지 흐름**을 보여 준다. 경로 작성·편집, 분석 탭, 레이어 설정 같은 계획 도구는 넓은 화면에 둔다. Capacitor 모바일 앱(`src/mobile`, 산행 동반)과는 별개다 — 웹 렌더러(`src/renderer`)의 좁은 화면 배치다.

**A. 화면 전환**

- 뷰포트 너비가 `COMPACT_MAX_WIDTH`(767 px) 이하이면 `App`이 `AppShellView` 대신 `CompactShellView`를 띄운다(`useIsCompactViewport` — `matchMedia` 구독, 너비가 바뀌면 셸을 바꾼다). 셸마다 지도를 새로 만든다.
- 지도는 `MapStageView`를 그대로 쓰고(데이터 동기화 훅 동일), 오버레이만 `variant`에 따라 좁은 화면용(`CompactMapOverlaysView`)으로 바꾼다.

**B. 좁은 화면 구성**

- 위: 앱 이름과 계정 버튼(비로그인이면 "로그인", 로그인하면 이름 첫 글자)만 있는 얇은 줄.
- 그 아래: 배너 "경로를 직접 그리고 날씨·시간표를 보려면 PC에서 열어 주세요." (가상 등산 중에는 숨긴다).
- 가운데: 지도 전체.
- 아래 시트(`CourseSheetView`):
  - 코스를 열지 않았을 때: "인기 코스" 가로 카드 목록(카드마다 코스 이름, 산 이름, 거리·누적 상승·예상 시간). 비로그인이고 베타 홍보 중이면 위에 "베타 기간에는 로그인만 하면 가상 등산이 무료입니다." 한 줄.
  - 코스를 열었을 때: 코스 이름·한 줄 소개, 지표(거리, 예상 시간, 누적 상승, 최고 고도, 난이도 — 모두 무료 지표), 가장 큰 버튼 "가상 등산 보기", "다른 코스 보기".
  - 공유 링크(`#share=`)로 연 계획도 같은 "코스를 열었을 때" 시트로 보인다(이름은 계획 이름, 소개 없음).
- "가상 등산 보기"는 기존 `startFlythrough`를 부른다 — 잠겨 있으면 기존 규칙대로 로그인 창(비로그인) 또는 구독 화면을 연다. 버튼 아래 보조 문구: 비로그인 + 베타 홍보 중이면 "로그인하면 바로 재생됩니다 · 베타 기간 무료".
- 가상 등산 중에는 시트를 숨기고 HUD와 좁은 화면용 컨트롤(재생·일시정지, 진행 막대, 배속, 종료)만 보인다. 시점은 조감(ORBIT)으로 고정한다(1인칭은 폰 화면에서 너무 가깝다). 시점 전환은 넓은 화면에서만.

**C. 인기 코스 데이터**

- `src/renderer/data/FeaturedCourses.json`: `[{ id, title, summary, plan }]` — `plan`은 `RoutePlan` 그대로(고도 포함 path). 앱은 동적 import로 읽고 `validateRoutePlan`으로 검증해 깨진 항목은 버린다(`FeaturedCourseCatalog`).
- 코스 열기(`loadFeaturedCourse`): 기존 고정 경로 열기와 같고, `planId` 없음·공유 상태 없음·최근 본 산에 기록하지 않음.
- 코스는 운영자가 로컬 개발 서버에서 앱의 경로 기능으로 만든 계획을 내보내 넣는다. 처음 목록은 북한산 백운대, 관악산 연주대, 설악산 대청봉(오색), 지리산 천왕봉(중산리), 한라산 성판악, 도봉산 신선대.

**D. 테스트**: 좁은 화면 판정(경계 767/768), 코스 목록 검증(깨진 항목 버림·순서 유지), 시트 상태 판정(코스 없음·인기 코스·공유 계획), 비로그인 안내 문구.

**범위 밖**: 좁은 화면에서 경로 작성·편집, 분석 탭(기상·시간표·탈출로·경사), 계획 저장·불러오기 목록, 레이어 설정, 현장 제보, 가상 등산 시점 전환, 코스 관리 화면(코스는 데이터 파일로만 바꾼다).

### F34. 이용 지표 (자체 집계, 2026-12-11)

홍보 채널별로 방문에서 가입·구독까지 얼마나 이어지는지 보려고, 외부 분석 도구 없이 **이미 쓰는 Supabase에 이벤트를 직접 남긴다.** 웹(넓은·좁은 화면), 모바일 앱, 소개 페이지 모두 같은 표에 남긴다. 새 수탁자·국외 이전은 없다(Supabase는 이미 처리방침에 있다).

**A. 서버 (`supabase/migrations/0006_AppEvents.sql`, 멱등)**

- `public.app_events`: `id`(identity), `created_at`(기본 now), `name`(`^[A-Z][A-Z_]{1,39}$`), `visitor_id`·`session_id`(uuid), `user_id`(uuid, null 가능, `auth.users` on delete set null), `platform`(`WEB`·`APP`·`ABOUT`), `layout`(`WIDE`·`COMPACT`·null), `props`(jsonb 객체, 2 KB 이하). 인덱스 `(created_at)`, `(name, created_at)`, `(visitor_id)`.
- RLS를 켜고 정책 없음, anon·authenticated 테이블 권한 없음. 기록은 `ridgeline_track_event(p_name, p_visitor_id, p_session_id, p_platform, p_layout, p_props)`(security definer, `search_path = ''`, anon·authenticated execute)로만 한다. `user_id`는 클라이언트가 보내지 않고 함수가 `auth.uid()`로 채운다. 형식이 틀리면 SQLSTATE 22023. 읽기는 운영자(SQL Editor·service_role)만.
- 보관: 365일. pg_cron이 있으면 매일 04:00(UTC)에 365일 지난 행을 지우는 작업 `ridgeline-app-events-retention`을 등록한다(비밀 값 없음).

**B. 클라이언트 (`src/renderer/analytics`)**

- `visitor_id`: 브라우저·앱 저장소(localStorage `trailstudio.visitorId`)에 처음 만든 무작위 uuid. `session_id`: 탭(sessionStorage `trailstudio.sessionId`)마다 무작위 uuid. 저장소를 쓸 수 없으면 메모리에서만 만든다.
- `trackEvent(name, props?)`: 서버 설정이 없거나 개발 빌드(`import.meta.env.DEV`)면 보내지 않는다. 실패해도 조용히 버린다(다시 보내지 않는다). props 값은 문자열(100자 이하)·숫자·불리언만 남긴다.
- **내부 기기 제외 (2026-12-15)**: 주소에 `?internal=1`을 붙여 한 번 열면 그 브라우저(localStorage `trailstudio.internal`)는 그 뒤로 이벤트를 보내지 않는다. `?internal=0`으로 되돌린다. 웹 앱과 소개 페이지가 같은 표시를 쓴다. 모바일 앱은 주소가 없어 표시할 수 없으므로 집계 SQL에서 운영자 계정으로 뺀다(`docs/ServerSetup.md` 14절).
- **자동화 브라우저 제외 (2026-12-15)**: `navigator.webdriver`가 켜져 있거나 User-Agent가 헤드리스·크롤러(`headless`, `bot`, `crawler`, `spider`, `lighthouse`, `vercel-screenshot`, `prerender`)면 보내지 않는다. 배포 직후 미리 보기 캡처 같은 방문을 거른다. 스스로 밝히지 않는 도구는 걸러지지 않는다.
- **직전 사이트 도메인 (2026-12-27)**: `ref`가 없는 방문의 경로를 알기 위해 `document.referrer`에서 도메인만 뽑아 `referrer`로 남긴다. 전체 주소·검색어는 보내지 않는다. 직전 사이트가 없거나 알리지 않거나 우리 사이트 안에서 옮겨 온 경우는 빈 문자열이고, 모바일 앱도 빈 문자열이다. 소셜 로그인에서 돌아온 방문은 로그인 공급자 도메인이 남으므로, 유입은 방문자의 첫 이벤트로 본다.
- 플랫폼은 진입점이 정한다(웹 렌더러 `WEB`, 모바일 앱 `APP`). 웹 레이아웃은 보낼 때의 화면 너비(F33)로 `WIDE`/`COMPACT`.
- 소개 페이지는 supabase-js 없이 REST rpc(`/rest/v1/rpc/ridgeline_track_event`, anon 키)로 `ABOUT_VIEW` 하나만 보낸다.

**C. 이벤트** (`AnalyticsEvent`)

| 이름 | 언제 | props |
| --- | --- | --- |
| `APP_OPEN` | 앱 화면을 처음 띄울 때 | `ref`(주소의 ref, F33 규칙), `referrer`(웹만), `hasShareLink` |
| `ABOUT_VIEW` | 소개 페이지를 열 때 | `ref`, `referrer` |
| `MOUNTAIN_SELECT` | 산을 고를 때 | `mountainId` |
| `COURSE_OPEN` | 인기 코스를 열 때(F33) | `courseId` |
| `ROUTE_EDIT_START` | 경로 작성을 켤 때 | — |
| `FLYTHROUGH_START` | 가상 등산 재생을 시작할 때 | — |
| `PAID_FEATURE_BLOCKED` | 잠긴 Plus 기능을 시작하려 할 때 | `feature` |
| `LOGIN_DIALOG_OPEN` | 로그인 창이 열릴 때 | — |
| `SIGN_IN` | 로그인 진행(SIGNING_IN) 뒤 로그인됐을 때 | — |
| `PLAN_SAVE` | 계획을 저장했을 때 | — |
| `GPX_EXPORT` | GPX를 내보냈을 때 | — |
| `PLAN_SHARE_OPEN` | 공유 링크로 계획을 열었을 때 | — |
| `SUBSCRIPTION_DIALOG_OPEN` | 구독 화면이 열릴 때 | — |
| `SUBSCRIBE_DONE` | 결제창에서 돌아와 구독이 확정됐을 때 | — |

가입 수는 `auth.users.created_at`으로 세고, 이벤트의 `user_id`와 이어 본다. 집계 SQL은 `docs/ServerSetup.md` 14절.

**D. 개인정보처리방침**: 1조에 "서비스 이용 기록(화면 방문·기능 사용 기록, 기기에 저장한 임의 식별 번호, 로그인했으면 계정)" 행을 넣고, "분석 도구를 사용하지 않는다" 문구를 "외부 광고·분석 도구는 사용하지 않고 서비스 개선을 위한 이용 통계를 직접 집계한다"로 바꾼다. 2조 목적에 "이용 통계와 서비스 개선", 4조에 "이용 기록은 1년 뒤 자동 삭제"를 더한다. 1조 방문 경로에 "직전 사이트의 도메인"을 더한다(2026-12-27).

**E. 테스트**: 식별 번호 만들기·재사용(저장소 없음 포함), props 정리, 보내지 않는 조건(설정 없음·개발), rpc 인자 형태, 마이그레이션 정적 검사(search_path·revoke·grant·auth.uid·정책 없음·보관 작업).

**범위 밖**: 대시보드 화면(SQL로 본다), 요청 수 제한, 오류 수집, 화면 녹화, IP·브라우저 정보 저장.

### F35. 계정 삭제와 Apple 로그인 (앱스토어 심사, 2026-12-11)

**A. 계정 삭제** (심사 지침 5.1.1(v))

- 웹: 계정 메뉴의 "계정 삭제"(로그아웃 아래, 빨간 글씨). 앱: 설정 → 계정의 "계정 삭제".
- 둘 다 같은 확인 창(`AccountDeleteDialogView`, 웹·앱 공용): 계획·공유 링크·즐겨찾기·현장 제보가 지워지고 되돌릴 수 없음, 구독 중이면 다음 결제가 멈추고 남은 기간도 끝남(환불은 약관 기준), 결제 기록은 법령에 따라 계정과 분리해 보관. 열면 취소 버튼에 포커스, 삭제 중에는 닫을 수 없다.
- "계정 삭제"를 누르면 Edge Function `account-delete`(JWT 검증)가 결과 확인 전 결제가 있으면 거절하고, 빌링키를 포트원에서 지운 뒤 `ridgeline_delete_account`(0007, service_role 전용)로 계정을 지운다. 딸린 행은 외래 키로 함께 지워지고 결제 기록·이용 기록은 계정 연결만 끊긴다.
- 성공하면 이 기기의 세션을 지우고 "계정을 삭제했습니다." 토스트. 실패하면 창 안에 네트워크·로그인 만료·그 밖(잠시 뒤 다시)으로 안내한다.
- 처리방침 4조에 직접 삭제 방법을 적는다.

**B. Apple 로그인** (심사 지침 4.8)

- `VITE_AUTH_PROVIDERS`에 `apple`을 넣으면 로그인 창에 "Apple로 계속하기"가 Apple 가이드 모양(흰 바탕·검은 글자·Apple 로고)으로 나온다. 흐름은 다른 소셜 로그인과 같은 PKCE.
- Apple Developer·Supabase 설정 절차는 `docs/ServerSetup.md` 16절.

**테스트**: 서버 처리기(빌링키 삭제 후 계정 삭제, 빌링키 삭제 실패에도 삭제, 구독 이력 없음, 대기 결제면 거절), 클라이언트·서버 함수 이름 일치, 실패 안내 문구, 마이그레이션 정적 검사.

## 5. 디자인

- Palantir Blueprint 다크 팔레트: 배경 `#111418` / 패널 `#1C2127` / 상승면 `#252A31` / 보더 `#2F343C`·`#404854`, 텍스트 `#F6F7F9`·`#ABB3BF`·`#738091`, 액센트 `#2D72D2`·`#4C90F0`, 성공 `#238551`, 경고 `#C87619`, 위험 `#CD4246`.
- 높은 정보 밀도, 1px 보더, 2px 라운드, 그림자 최소. 수치는 모노스페이스(IBM Plex Mono), 라벨은 Inter, 섹션 라벨은 대문자·자간 확대.
- **온톨로지 관점**: 산·경로·봉우리·대피소·약수터를 "객체 타입"으로 취급. 우측 **Object Inspector**가 선택 객체의 속성 테이블과 연결 객체(Links)를 보여준다.
- 레이아웃: 상단 타이틀바(드래그 영역, 앱명·현재 산·전역 액션) / 좌측 탐색·레이어 패널 / 중앙 3D 지도 / 우측 인스펙터(탭: 경로·객체·기상) / 하단 고도 프로파일 도크 / 최하단 상태바.
- UI 문구는 한글, 수치 단위는 SI.

## 6. 구조

파일명은 PascalCase, `index.ts(x)` 금지, re-export 금지, 화살표 함수, string enum.

```
src/
  shared/                     # main·renderer·web·mobile 공용 (electron·node:* import 금지 — 전역 fetch·Web Crypto만 사용)
    model/                    # GeoPoint, Trail, Poi, RoutePlan, WeatherForecast ... (순수 타입/enum)
                              #   산행 시간표(F27): HikingPace·PackWeight(enum), TimetableSettings, Timetable (TimetableDay — 일차별 요약, F30)
                              #   다일 산행(F30): TimetableWaypointSlots(경유점 자리 배열 — 머묾·숙박)
                              #   탈출로 분석(F28): ExitKind(enum), EscapeRoute(ExitCandidate·EscapeCheckpoint·EscapeRoute)
                              #   경사 분석(F29): GradeBand·SlopeDirection·DifficultyFactor·RouteComparisonMetric·RouteComparisonIssue(enum),
                              #   SlopeAnalysis(SlopeDistribution·SteepSection·SteepSectionSummary), DifficultyExplanation, RouteComparison(RouteComparisonRow)
                              #   산행 모드(모바일 M1): LocationFix, RouteProgress, OffRouteState(enum), SunsetRiskLevel(enum)
    data/                     # CuratedMountains.ts(큐레이션 명산), KfsMountainCatalog.json(생성한 산림청 산 목록 — 커밋, F18)
                              #   EastWestTrail.json(생성한 동서트레일 구간 — 커밋, F19)
    ipc/IpcChannel.ts         # IPC 채널 enum
    ipc/HikeApi.ts            # window.hike API 인터페이스 (데스크탑 preload·웹 WebHikeApi가 구현, 공유 링크 기준 주소·열기 여부 — F31)
    domain/                   # 순수 로직 (테스트 대상, DOM·Node API 미사용)
      geo/GeoMath.ts, PathSimplifier.ts, NominatimBounds.ts(Nominatim boundingbox 해석, F1-B)
      elevation/TerrariumCodec.ts, ElevationSpikeFilter.ts
      overpass/OverpassParser.ts, BuildingParser.ts, BuildingQuery.ts
      photo/CommonsParser.ts
      route/TrailGraph.ts, RouteStats.ts, HikingTime.ts, DifficultyRater.ts, MinHeap.ts
      route/Timetable.ts, TimetableSettingsRules.ts, TimetableDaylight.ts   # 산행 시간표 계산·설정 정규화·경유점 동기화·일몰 역산 (F27), 숙박·일차별 요약·일차별 일몰 확인 (F30)
      route/EscapeRoute.ts, EscapeRouteTiming.ts   # 탈출로 분석: 하산 지점 후보·확인 지점·다중 출발 최단 거리·경로 바꾸기 형상, 시간·하강 (F28)
      route/Grade.ts, ProfileBuilder.ts, PathElevation.ts, SlopeAnalysis.ts, RouteComparison.ts   # 경사 값·구간 판정(차트 공용), 프로파일 만들기, 경로 고도 있음 판정, 경사 분포·급경사 구간, 경로 비교 (F29)
                              #   DifficultyRater.explainDifficulty — 난이도 근거 (F29)
      gpx/GpxCodec.ts, GpxFileRules.ts
      scene/SunPosition.ts, SceneLighting.ts, WeatherEffect.ts, CloudCover.ts, TreeScatter.ts
      sun/DaylightPlanner.ts
      mountain/MountainCatalog.ts, MountainListLimit.ts   # 산 목록 합치기·검색·형식 검사, 목록 그리기 한도 (F18)
      eastwesttrail/EastWestTrail.ts   # 동서트레일 데이터 타입·형식 검사·제목/경로 문구·임시 산 id (F19)
      field/LocationFilter.ts, RouteProgressCalculator.ts, OffRouteDetector.ts, SunsetRisk.ts
                              # 산행 모드(모바일 M1): 위치 거르기(튄 채택 점 뒤 기준점 다시 잡기 포함), 경로 진행률·남은 값(누적 합 색인), 경로 이탈 상태 기계,
                              #   일몰 위험 등급 (MobileSpec §12.2–12.5)
    port/                     # HttpPort, HttpMethod, CachePort, PlanRepository, ClockPort, SystemClock
    service/                  # 공용 데이터 서비스: HikeDataGateway(입력 검증 + 서비스 조립), OverpassService(미러 헤징),
                              #   BuildingService, WeatherService, GeocodeService, PhotoService, PlanLibraryService,
                              #   DataEndpoints(API·미러 주소), FetchJsonRequest(fetch + 타임아웃), SupersededRequestError(+ isSupersededRequestError — IPC를 건넌 메시지도 판정)
    cloud/                    # 서버 연동 순수 로직 (F12): CloudConfig, OAuthCallback, OAuthUrlRule, AuthorizeUrlValidator, CloudEnvOrigin, CloudBuildGuard ...
    security/ContentSecurityPolicy.ts  # 데스크탑·웹·모바일 CSP (모바일은 포트원 결제 허용 없음)
    validation/InputValidator.ts       # API 경계 입력 검증 (영역·좌표·경로·계획·URL)
    validation/PublicSiteUrl.ts        # 개인정보처리방침·이용약관·구독 페이지(`<사이트>/?subscribe=1`) 주소 조립·검증 (F13·F14), 기준 주소 검증(resolvePublicSiteBase)
    web/DevRedirectPath.ts             # dev·preview 서버의 `/app`·`/app/…` → `/`·`/…`, `/about` → `/about/` 넘기기 판정 (배포와 같은 최종 목적지 — F21)
    web/OpenGraphTags.ts, HtmlTagName.ts, HtmlHead.ts  # 웹 HTML(앱·소개 페이지) 공유 미리보기 태그(OG·Twitter·canonical·아이콘) 생성, head 끼워 넣기(CSP는 charset 뒤)·HTML 이스케이프 (F20)
    share/                    # 계획 공유 순수 로직 (F31): PlanShareRole(enum), PlanShareLink(공유 주소 만들기·프래그먼트 읽기·지우기·토큰 형식),
                              #   PlanShareCodec(rpc 응답 검증 — 계획 data는 validateRoutePlan, 편집자 한도)
    report/                   # 등산로 현장 제보 순수 로직 (F22): FieldReportKind(enum)·FieldReportKindMeta(라벨·색·글자), FieldReport(타입),
                              #   FieldReportRules(검증·정규화·상수), FieldReportCodec(행 디코드·insert 본문), FieldReportTime(경과·만료 문구),
                              #   FieldReportBounds(조회 경계 상자), FieldReportMessage(문구), FieldReportDraftError(enum)
    billing/                  # 구독 결제 공용 로직 (F14): PlanInterval·SubscriptionStatus·PaidFeature·BillingErrorCode 등 enum,
                              #   Subscription, PlanIntervalGuard, BillingPricing, Entitlement(판정·새 구독/해지/재개 조건),
                              #   BillingCallback, CustomerKeyRule, PortOneClientConfig(·ValueStatus), PortOneCardIssuer,
                              #   BillingErrorMessage, BillingCheckout(Mode)(결제 방식), BillingRequestError, SubscribeIntent
    util/                     # HedgedRequest, InFlightRegistry, KeyedSerialQueue, CacheFreshness, Sha256, Uuid,
                              #   TypeGuard, MathUtil, Color, TimeUtil(Date 범위 판정)
  main/
    Main.ts                   # 앱 부트스트랩, 창 생성, CSP 헤더, 창 밖 링크 처리
    AppOrigin.ts              # 앱 문서 판정, dev 서버 소스
    CloudEnv.ts               # main용 서버 설정(VITE_SUPABASE_*) 검증 결과
    IpcRegistry.ts            # ipcMain 핸들러 등록 (공용 게이트웨이 + 데스크탑 어댑터 주입)
    service/                  # 데스크탑 어댑터: HttpClient(Node fetch), DiskCache, PlanStore(계획 파일), GpxFileService(대화상자)
    service/OAuthLoopbackServer.ts  # 로그인 루프백 수신 (127.0.0.1:47821, 로그인 시도 동안만)
  preload/Preload.ts          # contextBridge로 window.hike 노출
  renderer/
    index.html, Renderer.tsx, App.tsx
    assets/trees/             # 나무 스프라이트 아틀라스 (F10)
    data/                     # Mountains(큐레이션 + 산림청 산을 합친 MOUNTAINS), ObjectCatalog, SceneCatalog
    model/                    # renderer 전용 enum·타입 (EscapeSectionMode — 탈출로 섹션 표시 방식, F28; SlopeSectionMode — 경사 분석 섹션 표시 방식, F29;
                              #   PlanSaveTarget·PlanShareBannerKind·PlanShareAvailability — 계획 공유, F31)
    cloud/                    # 서버 연동 (F12): CloudEnv, CloudClient(supabase-js 지연 로드), CloudGateway·AuthPort(포트)와 Supabase 구현,
                              #   AuthService, AccountController, AccountService, Cloud*Repository, CloudSession, SettingsSync,
                              #   FavoriteService, RecentService, DevicePlanImport, UserDataReset
                              #   구독 (F14): SubscriptionRepository(구독 행 읽기), BillingGateway(Edge Function 포트)·SupabaseBillingGateway
                              #   (웹만 주입 — 데스크탑은 읽기 전용이라 결제 함수를 만들지 않는다), BillingFunction,
                              #   BillingReturn(결제 복귀·subscribe 표지 수집, 로그아웃 상태 복귀는 즉시 폐기), SubscriptionService
                              #   현장 제보 (F22): FieldReportRepository(조회 rpc·insert·delete), CloudRpc(rpc 이름 enum)
                              #   계획 공유 (F31): PlanShareRepository(공유 rpc 6개 — 응답 형식 검증), PlanShareAccess(앱 저장소 — anon·로그인 공용),
                              #   PlanSharePending(로그인 뒤 다시 열 수정 링크 표지 — 10분 만료)
                              #   베타 개방 (F14-B): BetaAccessRepository(app_settings.beta_open 읽기 — 실패·행 없음은 false, 인증 만료는 reject)
    service/                  # ElevationSampler(DEM 타일 fetch + 디코드), ImagerySampler, Mountain·Plan·RouteService 등,
                              #   FlythroughLauncher(가상 등산 시작 — 구독 확인), PlanLimitMessage(한도 문구 템플릿),
                              #   PaidWeatherSync(기상 기능이 풀릴 때만 예보 요청 — ui/shell/usePaidWeatherSync가 시작·정리)
                              #   동서트레일 (F19): EastWestTrailLoader(JSON 지연 로드·형식 검사), EastWestTrailPlan(구간 → 임시 산·경로),
                              #   PlanService.openEastWestTrailSection(구간을 고정 경로로 열기)
                              #   MapSearchService(지도 위 지명 검색·선택·지우기, F1-B)
                              #   FieldReportService(현장 제보 불러오기 디바운스·제보·삭제 — createFieldReportService로 만들고 앱 인스턴스 fieldReportService, F22)
                              #   EscapeRouteService(탈출로 분석 — 디바운스·재계산 건너뛰기·취소, 행 고르기, 경로 바꾸기·되돌리기, F28)
                              #   EscapeRouteCache(탈출로 노드 고도·시간 캐시, F28)
                              #   PlanShareService(공유 링크 열기·권한 갱신·수정 참여·로그인 표지·링크 창·공유받은 목록·손상된 계획 공유 끄기, F31),
                              #   RouteLoadGeneration(경로 열기 요청 순번 — 늦은 공유 링크 응답 버림, F31),
                              #   PlanService.loadSharedPlan·saveCurrentPlan 저장 분기(복사·공유 저장, F31)
    state/                    # zustand 스토어 (계정: AccountStore, FavoriteStore, RecentStore, DeviceImportStore, 구독: SubscriptionStore,
                              #   동서트레일: EastWestTrailStore — 구간·불러오기 상태, 지도 위 지명 검색: MapSearchStore — F1-B,
                              #   탈출로: EscapeRouteStore — 결과·행별 시간·고른 행·되돌리기, F28,
                              #   경사 분석: SlopeAnalysisStore — 지도에 그릴 급경사 구간·고른 구간·비교 계획, F29,
                              #   계획 공유: PlanShareStore — 지금 연 공유 계획·공유받은 목록·링크 창, F31)
    map/                      # MapLibre 래퍼, 레이어, 플라이스루 컨트롤러 (useEastWestTrailLayerSync — 동서트레일 소스 반영·지연 로드, F19)
                              #   FieldReportLayers(현장 제보 소스·레이어·피처)·useFieldReportLayerSync(목록 반영·moveend 조회 — 모바일 공용)·ClusterZoom(클러스터 확대, F22)
                              #   CameraMoves.moveCameraToPlace·usePlaceMarker(지명 검색 위치 이동·임시 표시, F1-B)
                              #   useEscapeRouteHighlight(고른 탈출로 점선·하산 지점 표시, F28)
                              #   useSlopeAnalysisHighlight(급경사 구간 선·비교 계획 점선 표시, F29)
    ui/                       # *View.tsx 컴포넌트, use*State.ts 훅 (account/: 설정 안내·로그인·계정 메뉴·가져오기 배너)
                              #   billing/ (F14): SubscriptionView(구독 대화상자 조립)·SubscriptionStatusView·SubscriptionPlanPickerView·
                              #   SubscriptionManageView(웹: 해지·재개, 데스크탑: 웹에서 관리)·SubscriptionFooterView(약관 링크),
                              #   PaidFeatureLockView(Plus 전용 잠금), useSubscriptionState, usePaidFeature, useSubscriptionFocusRefresh,
                              #   useDialogFocus, useCancelStepFocus(해지 확인 단계 포커스), SubscriptionDialogRule(닫기·포커스·노출 판단),
                              #   SubscriptionDisplay(표시 문구)
                              #   explore/ 동서트레일 (F19): EastWestTrailSectionsView(불러오는 중·실패·목록), EastWestTrailRowView,
                              #   useEastWestTrailSectionsState(섹션을 처음 열 때 지연 로드)
                              #   map/ 지명 검색 (F1-B): MapPlaceSearchView(검색창)·MapPlaceResultsView(결과 드롭다운)·useMapPlaceSearchState
                              #   route/ 산행 시간표 (F27): useRouteScheduleState(경로 일정 — 경로 탭·지도 HUD·프로파일·기상 탭 공용)
                              #   inspector/ 산행 시간표 (F27): TimetableSectionView·TimetableSettingsView·TimetableTableView·TimetableSummaryView, useTimetableState
                              #   inspector/ 다일 산행 (F30): TimetableRowView(시간표 한 줄 — 숙박 토글·다음 날 출발 시각), useTimetableOvernightState
                              #   inspector/ 탈출로 (F28): EscapeSectionView·EscapeTableView, useEscapeSectionState
                              #   inspector/ 경사 분석 (F29): SlopeSectionView·SlopeDistributionView·SteepSectionTableView·DifficultyBasisView·RouteComparisonView, useSlopeSectionState
                              #   report/ 현장 제보 (F22): FieldReportToolbarView(제보 버튼·모드 안내)·FieldReportComposeDialogView(작성 모달)·
                              #   FieldReportObjectView(인스펙터)·FieldReportKindPickerView·FieldReportKindBadgeView, use*State(작성·상세·툴바·모달 — 모바일 시트와 공용)
                              #   share/ 계획 공유 (F31): PlanShareBannerView(경로 탭 배너)·PlanShareDialogView·PlanShareLinkRowView(링크 창)·
                              #   SharedPlansView·SharedPlanRowView(공유받은 계획), usePlanShareLink(웹 주소의 #share= 열기), use*State;
                              #   explore/CorruptedPlansView·CorruptedPlanRowView(손상된 계획 — 삭제·공유 끄기, F31)
    util/                     # renderer 순수 유틸 (포맷·프로파일·장면 시간·나무 스프라이트 계산 등, EastWestTrailFormat — 동서트레일 행·경로 이름 문구,
                              #   RouteSchedule — 경로 일정·시간표 경과, TimetableDisplay — 시간표 표시 문구·입력 정규화 (F27), 일차 머리 행·일차 묶기·1일차 기준 문구 (F30),
                              #   EscapeRouteDisplay — 탈출로 고정 문구·행 표시 값·섹션 표시 방식 (F28),
                              #   SlopeDisplay — 경사 분석 고정 문구·분포·급경사·난이도 근거·비교 표시 값·섹션 표시 방식·선택 정리 (F29),
                              #   SelectableTable — 행 고르기 표 공용 행 클래스·버튼 안 클릭 판정 (F28·F29),
                              #   PlaceCameraMove — 지명 이동 방식 결정, ListboxNavigation — 목록 화살표 인덱스, F1-B,
                              #   PlanShareDisplay — 공유 문구·저장 분기·배너 종류·링크 창 가능 여부, F31)
    style/                    # 디자인 토큰 CSS
  web/                        # 웹 진입점과 브라우저 어댑터
    index.html                # 웹 앱 페이지 (사이트 루트 — F21)
    about/index.html          # 소개 페이지 (/about/, React·지도 번들 없음 — F21)
    landing/                  # 소개 페이지 스크립트·스타일 (F21): Landing.ts(진입점 — 나타나기·내비·히어로),
                              #   HeroMotion.ts(스크롤 진행률 → 히어로 scale·어두움, 내비 배경 판정), Landing.css
    WebRenderer.tsx, style/WebPlatform.css
    WebHikeApi.ts             # 공용 게이트웨이 + 브라우저 어댑터 주입
    BrowserHttpAdapter.ts, ExternalLinkAdapter.ts, GpxFileAdapter.ts
    OAuthRedirectAdapter.ts   # 웹 로그인 리디렉션 (redirect URL = origin + pathname)
    PortOneBillingAdapter.ts  # 포트원 V2 브라우저 SDK 지연 로드·카드 빌링키 발급창 (F14)
    public/                   # 빌드 루트로 복사: Privacy.html, Terms.html(이용약관 초안 — 사업자 정보·환불 규정은 운영자가 채움), vercel.json,
                              #   OgImage.png(공유 미리보기 1200×630)·Icon-180.png·Icon-32.png (`npm run og-image`로 생성 — 커밋, F20)
                              #   landing/*.webp(소개 페이지 앱 화면 캡처 — F21)
    IndexedDbConnection.ts, DatabaseProvider.ts, StorageRetry.ts   # 연결 제공·재연결·용량 초과 재시도
    IndexedDbCache.ts, IndexedDbPlanRepository.ts, CacheRecord.ts
    MemoryCache.ts, MemoryPlanRepository.ts                        # IndexedDB를 쓸 수 없을 때
    BrowserStorage.ts         # IndexedDB 열기·메모리 대체 (웹·모바일 공용)
    StartupMessage.ts         # 시작 실패 안내 문구 (웹·모바일 진입점 공용)
  mobile/                     # 모바일 앱(Capacitor) 진입점과 어댑터 (docs/MobileSpec.md 7·11)
    index.html, MobileRenderer.tsx, MobileAppRoot.tsx, MobileApp.tsx, style/(Mobile.css, MobilePlatform.css)
    MobileHikeApi.ts, MobileHikeApiParts.ts   # 공용 게이트웨이 + 웹 어댑터 + 딥링크 로그인·읽기 전용 결제·미지원 GPX
    DeepLinkOAuthAdapter.ts   # 로그인 시트 + trailstudio://auth/callback 수신
    map/                      # 계획 상세(현재 위치 화면) 2D 지도 (MobileMapStyle, useMobileHikingMap)
    model/                    # 모바일 enum·타입 (MobileTab, MobileTabItem, MobilePlanListStatus)
    util/                     # 순수 함수 (MobilePlanSummary, MobilePlanDetail, MobileRouteStats, MobilePlanListState, MobileSubscriptionLabel)
    ui/                       # plans/(목록·상세·지도), settings/(설정 묶음 뷰), shell/(셸·하단 탭)
vite.mobile.config.ts         # 모바일 빌드 (root src/mobile → dist-mobile/, 모바일 CSP meta)
capacitor.config.ts           # Capacitor 설정 (appId·appName·webDir)
ios/, android/                # Capacitor 네이티브 프로젝트 (빌드 산출물은 각 .gitignore로 제외)
supabase/                     # 서버 (F14): migrations/(0001_Init·0002_Subscription·0003_BetaAccess·0004_FieldReports·0005_PlanShares), functions/(billing-* Edge Function, _shared/ 공용 코드), config.toml
scripts/                      # 개발용 스크립트 (RenderTreeSprites.mjs, tree-sprites/ — 나무 스프라이트 렌더링, RenderAppIcon.mjs — 앱 아이콘, RenderOgImage.mjs — 공유 미리보기 이미지·웹 아이콘 F20)
  trail-tiles/                # 국내 등산로 타일 생성 (F17, tsx): BuildTrailTiles.ts(진입점), OsmReader.ts, KfsReader.ts, KfsCoordinate.ts, KfsMerge.ts, SpatialGrid.ts(격자 색인), TrailTileBuilder.ts,
                              #   TrailTilesVitePlugin.ts(웹 dev 서빙·build 복사), CheckTrailTiles.ts·TrailTileDirectoryCheck.ts(배포 전 타일 폴더 검사)
  mountain-catalog/           # 국내 산 목록 생성 (F18, tsx): BuildMountainCatalog.ts(진입점), MountainCatalogBuilder.ts(지역·정상·겹침 정리), SummitSource.ts,
                              #   DemSampler.ts(Terrarium z12 쌍선형 보간), CachedDemTileSource.ts(디스크 캐시 타일 받기 — 동시 8·30초 제한·재시도·PNG 서명 확인),
                              #   TerrariumPng.ts(node:zlib PNG 디코더)
  east-west-trail/            # 동서트레일 구간 데이터 생성 (F19, tsx): BuildEastWestTrail.ts(진입점), EastWestTrailSections.ts(코스정보 PDF에서 옮겨 적은 구간·묶음),
                              #   EastWestTrailGpxReader.ts(GPX 조각 읽기·zip 안 .gpx 꺼내기), EastWestTrailBuilder.ts(그래프·줄 잇기·구간 나누기·단순화·보고),
                              #   EastWestTrailBoundaryMethod.ts(경계 결정 방식)
data/                         # (gitignore) 원천 데이터·생성한 등산로 타일 data/trail-tiles/v1/
build/                        # 앱 아이콘 원본(Icon.svg)과 생성물(Icon.png, Icon.icns) — electron-builder 리소스 (F13), 공유 미리보기 이미지 원본(OgImage.html, F20)
tests/                        # vitest (node 환경 단위 테스트)
```

보안: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP로 허용 호스트 제한. 외부 링크는 데스크탑이 `shell.openExternal`(IPC·창 이동·새 창 요청 모두), 웹이 `noopener,noreferrer` 새 탭으로 열며, 양쪽 모두 같은 `validateHttpsUrl`(https만, 2048자 이하, 사용자 정보가 든 URL 거부)을 통과한 링크만 연다.

## 7. 도메인 계약 (테스트 기준)

정확한 시그니처는 `src/shared/model/*`과 `tests/*`가 기준이다. 요약:

- `GeoMath`: `computeDistance(a, b)` 하버사인(m), `computeBearing(a, b)`(0–360°), `interpolatePoint(a, b, t)`, `computePathLength(points)`, `resamplePath(points, stepMeters)`, `locateAlongPath(points, distance)`.
- `TerrariumCodec`: `decodeElevation(r, g, b) = r*256 + g + b/256 - 32768`, `toTileCoordinate(point, zoom)` → `{x, y, z, pixelX, pixelY}` (256px 타일).
- `OverpassParser`: `parseOverpassResponse(json)` → `{ trails: Trail[], pois: Poi[] }`.
- `TrailGraph`(반환 그래프는 `nodes: Map<nodeId, { point }>` 노출): `buildTrailGraph(trails)`, `findNearestNode(graph, point, maxMeters)`, `findShortestPath(graph, fromId, toId)` → `GeoPoint[] | null`.
- `RouteStats`: `computeRouteStats(profile)` — 누적 상승/하강은 노이즈 임계값(3 m) 히스테리시스 적용.
- `HikingTime`: Tobler `speed(km/h) = 6·exp(-3.5·|slope + 0.05|)`, 구간별 적분, 휴식 계수 미포함.
- `DifficultyRater`: `effort = 거리(km) + 누적상승(m)/100` → <8 쉬움, <16 보통, <28 어려움, 이상 전문가. sac_scale이 최소 등급을 끌어올림(mountain_hiking→보통, demanding_mountain_hiking→어려움, alpine 이상→전문가).
- `GpxCodec`: `serializeGpx(plan)` / `parseGpx(xml)` 왕복 가능. DOMParser 없이 동작(Node·브라우저 공용).
- `CommonsParser`: `parseCommonsResponse(json)` → `Photo[]` (좌표·썸네일 없는 항목과 비이미지 제외, HTML 제거), 허용 호스트 외 URL 제외, 라이선스 URL은 표준 라이선스 호스트만 허용(http는 https로 승격), pageid 중복 제거). `stripHtml(text)`.
- `SunPosition`: `computeSunPosition(point, date)` → 고도·방위(북 0° 시계 방향). `SceneLighting`: `resolveDayPhase(altitude)`(밤 < −6° ≤ 박명 < 0° ≤ 골든아워 < 6° ≤ 낮), `computeSceneLighting({ sun, cloudCover })`. `WeatherEffect`: `resolveWeatherEffect({ weatherCode, precipitation, cloudCover })` → 종류·세기. `TreeScatter`: `scatterTreePoints(...)`, `isVegetationColor(r, g, b)`, `buildTreeRing(point, radius, sides)`.
- `DaylightPlanner`: `planDaylight({ summit, departure, durationSeconds })` → 일출·일몰·하산 시각·여유(분)·경고 여부·어둠 속 이동 시간(`darkMinutes`: 산행 구간 중 출발 전날~도착 다음 날 각 태양일의 일출→일몰 구간 밖에 있는 분, 일출·일몰이 없으면 정오 태양 고도로 극야=낮 없음/백야=태양일 전체를 판정)·야간 산행 여부(`isNightHike`: 산행 시간 > 0이고 낮 구간과 전혀 겹치지 않음). 기준 태양일은 출발이 속한 지방 태양일이며, 그날 시민 박명 종료 이후 출발이면 다음 날. 출발 시각·소요 시간이 올바르지 않거나 예상 도착 시각이 Date 범위(`TimeUtil.isValidTimeMs`)를 벗어나면 `planDaylight`는 오류를 던지고, `planDaylightSafely`는 null을 돌려준다(화면은 이쪽을 쓴다).

## 8. 검증

- `npm run typecheck`, `npm run lint`, `npm test`, `npx electron-vite build`, `npm run build:web` 모두 통과.
- `npm run dev`로 앱 실행 후 산 선택 → 경로 작성 → 프로파일 → 가상 등산까지 수동 확인.
- 서버(F12): 환경 변수 없이 실행하면 설정 안내 화면만 보이는지 확인. `.env.local`을 채운 뒤 로그인 없이 본 화면이 뜨는지 → 타이틀바 "로그인"으로 로그인 창 → 공급자 로그인(데스크탑: 브라우저 대기 안내·취소, 웹: 페이지 이동 후 돌아와 주소에서 `code`가 지워짐) → 계획 저장·새로 고침 후 목록 유지 → 별 토글·최근 본 산 → 레이어 변경 후 다시 로그인해도 유지 → 기기 계획 가져오기 배너(가져오기·닫기) → 계정 메뉴 로그아웃 시 비로그인 상태로(본 화면 새로 마운트, 로그인 창 안 열림) 돌아가고 다른 계정으로 로그인해도 이전 데이터가 보이지 않는지 확인.
- 웹: `npm run dev:web`(또는 `npm run build:web` 후 `npm run preview:web`)를 https로 열어 산 선택 → 경로 작성 → 계획 저장 후 새로 고침해도 목록 유지 → GPX 내보내기·가져오기(취소 포함) → 외부 링크 새 탭까지 수동 확인.
- 구독(F14, 포트원 테스트 채널의 Store ID·채널 키와 `docs/ServerSetup.md`의 서버 설정으로): 무료 계정에서 가상 등산·GPX 내보내기·기상·일조가 "Plus 전용"으로 잠기고 계획 4개째 저장이 막혀 구독 화면이 열리는지 → 웹에서 월/연 구독(결제창 열림·창을 닫았을 때 복귀 주소의 `code` 확인·실패 시 안내) → 성공 후 주소에서 `billing`·`billingKey`가 지워지고 잠금이 풀리는지 → 결제 확정 중에는 Esc·배경 클릭·닫기 버튼으로 닫히지 않는지 → 해지(ACTIVE: 기간 끝까지 사용 안내, PAST_DUE: 바로 끝남 안내)·재개, 해지 확인 단계에서 포커스가 "계속 구독"으로 갔다가 돌아오는지 → 로그아웃 상태로 결제 복귀 시 로그인 창 안내 → 데스크탑 "구독 관리"가 상태만 보여 주고(구독·해지·재개 버튼 없음) "웹에서 관리"가 웹 `?subscribe=1`을 브라우저로 열며(로그인 전이면 로그인 후 구독 화면) 앱으로 돌아와 포커스·새로 고침으로 상태가 바뀌는지, 데스크탑에서 `billing-*` 요청이 나가지 않는지 → 무료 계정에서 기상 예보 요청이 나가지 않고 구독하면 불러오는지 → `VITE_PORTONE_STORE_ID`·`VITE_PORTONE_CHANNEL_KEY`가 없으면 "결제가 아직 준비되지 않았습니다", 형식이 다른 값(API Secret 등)이면 build·dev가 실패하는지 → 웹 콘솔에 CSP 위반이 없는지 → `Terms.html`·`Privacy.html` 링크 확인.
- 서버 적용 후 확인은 `docs/ServerSetup.md` 9절의 체크리스트(9.10 적용 후 확인 체크리스트)를 따른다.

## 9. 범위 밖 (이번 버전)

오프라인 타일 팩, 국립공원 통제 구간 실시간 정보, 실시간·오프라인 동기화(F12 참고), 라이트 모드, 설치 패키지 서명.
구독(F14): 환불·부분 환불 자동화, 요금제 변경(월↔연)·일할 계산, 쿠폰·무료 체험, 계좌이체 자동결제, 영수증 메일, 결제 수단 변경, 앱 내 결제 내역 화면, 데스크탑 앱 안 결제창, 유료 기능의 서버 측 강제(계획 수 한도 제외).
