import type { BillingAuthRequest, BillingCheckout } from '../billing/BillingCheckout';
import type { BoundingBox } from '../model/BoundingBox';
import type { BuildingQueryResult } from '../model/BuildingQueryResult';
import type { GeoPoint } from '../model/GeoPoint';
import type { GeocodeResult } from '../model/GeocodeResult';
import type { Photo } from '../model/Photo';
import type { RoutePlan } from '../model/RoutePlan';
import type { TrailNetwork } from '../model/TrailNetwork';
import type { WeatherForecast } from '../model/WeatherForecast';

/**
 * renderer가 쓰는 `window.hike` API. 데스크탑은 preload(IPC), 웹은 WebHikeApi가 구현한다.
 * 모든 메서드는 실패 시 한글 메시지를 담은 Error로 reject 한다.
 */
export interface HikeApi {
  /** 영역 내 등산로·POI 조회 (국내: 자체 정적 타일 F17, 칸 캐시 7일 / 범위 밖·타일 주소 없음: Overpass, 캐시 7일) */
  fetchTrailNetwork: (bounds: BoundingBox) => Promise<TrailNetwork>;
  /**
   * 국내 등산로 타일 기준 주소가 설정됐는지 (IPC 없이 바로 돌려준다). false면 fetchTrailNetwork가 모두 공용 Overpass로 가므로
   * 화면 영역 등산로 자동 조회(F24)를 하지 않는다
   */
  hasTrailTiles: () => boolean;
  /** 지점의 48시간 시간별 예보 (Open-Meteo, 캐시 30분). elevation(m)을 주면 해당 고도로 보정 */
  fetchWeather: (point: GeoPoint, elevation?: number) => Promise<WeatherForecast>;
  /** 지명 검색 (Nominatim) */
  searchPlace: (query: string) => Promise<GeocodeResult[]>;
  /** 영역 내 좌표가 있는 현장 사진 (Wikimedia Commons, 캐시 7일). 없으면 빈 배열 */
  fetchPhotos: (bounds: BoundingBox) => Promise<Photo[]>;
  /**
   * 경로(2–20,000점, 총길이 300 km 이하) 양쪽 300 m 안의 건물 외곽선 (Overpass 폴리라인 버퍼 질의, 캐시 7일, 최대 3000동).
   * 데이터 서비스가 경로를 단순화(허용 오차 15 m, 최대 400점)해 질의하고, 반올림 후 한 점으로 모이면 질의 없이 빈 결과.
   * isTruncated는 원시 응답 원소 수가 상한에 닿았는지. 가상 등산 장면의 입체 건물용
   */
  fetchBuildings: (path: GeoPoint[]) => Promise<BuildingQueryResult>;
  /** 저장된 계획 목록 (updatedAt 내림차순) */
  listPlans: () => Promise<RoutePlan[]>;
  /** 계획 저장(같은 id면 덮어씀). 저장된 계획 반환 */
  savePlan: (plan: RoutePlan) => Promise<RoutePlan>;
  deletePlan: (planId: string) => Promise<void>;
  /** GPX로 내보낸다 (데스크탑: 저장 대화상자 → 저장 경로, 웹: 파일 다운로드 → 파일 이름). 취소 시 null */
  exportGpx: (plan: RoutePlan) => Promise<string | null>;
  /** GPX 파일(.gpx, 20 MB 이하)을 골라 XML 문자열 반환 (데스크탑: 열기 대화상자, 웹: 파일 선택), 취소 시 null */
  importGpx: () => Promise<string | null>;
  /** https 링크를 연다 (데스크탑: 기본 브라우저, 웹: noopener·noreferrer 새 탭) */
  openExternal: (url: string) => Promise<void>;
  /**
   * 개인정보처리방침 주소 (openExternal로 연다). IPC 없이 바로 돌려준다.
   * 데스크탑: 빌드 시 VITE_PUBLIC_SITE_URL(배포된 웹 주소)로 만든 `<값>/Privacy.html`, 없거나 잘못되면 null(링크 숨김).
   * 웹: 현재 페이지(사이트 루트의 앱) 기준 `./Privacy.html`.
   */
  getPrivacyPolicyUrl: () => string | null;
  /**
   * 이용약관 주소 (openExternal로 연다). 규칙은 getPrivacyPolicyUrl과 같다.
   * 데스크탑: `<VITE_PUBLIC_SITE_URL>/Terms.html`, 없거나 잘못되면 null(링크 숨김). 웹: 현재 페이지 기준 `./Terms.html`.
   */
  getTermsUrl: () => string | null;
  /**
   * 계획 공유 링크(F31 — `<기준 주소>#share=<토큰>`)의 기준 주소. IPC 없이 바로 돌려준다.
   * 데스크탑: VITE_PUBLIC_SITE_URL을 resolvePublicSiteBase로 검증한 주소(링크는 웹에서 연다), 없거나 잘못되면 null(링크를 만들 수 없음).
   * 웹: 현재 페이지(사이트 루트의 앱) 기준 주소. 모바일: null(범위 밖).
   */
  getPlanShareBaseUrl: () => string | null;
  /** 주소의 공유 링크(`#share=`)를 이 플랫폼에서 여는지 (웹만 true — 데스크탑은 링크 만들기만, 모바일은 범위 밖) */
  canOpenPlanShareLinks: () => boolean;
  /**
   * 구독 결제 시작 방식 (IPC 없이 바로 돌려준다).
   * 웹: IN_APP — VITE_PORTONE_STORE_ID·VITE_PORTONE_CHANNEL_KEY 형식이 맞을 때만 isReady.
   * 데스크탑: EXTERNAL_SITE — VITE_PUBLIC_SITE_URL로 만든 `<사이트>/?subscribe=1` 주소가 있을 때만 isReady.
   */
  getBillingCheckout: () => BillingCheckout;
  /**
   * 포트원 결제창(빌링키 발급 — 자동결제 카드 등록)을 연다. 웹만 지원한다 — SDK를 처음 필요할 때 불러오고,
   * 성공·실패 시 현재 페이지(`?billing=return&interval=…&customerKey=…` + 포트원 결과 쿼리)로 이동하므로 보통 resolve 하지 않는다.
   * 실패하면 `code`(BillingErrorCode)를 담은 Error로 reject 한다 (사용자 취소는 USER_CANCELED).
   * 데스크탑: 결제창을 앱 안에서 열지 않으므로 NOT_CONFIGURED로 reject 한다.
   */
  requestBillingAuth: (request: BillingAuthRequest) => Promise<void>;
  /**
   * OAuth(PKCE) 로그인의 redirect URL.
   * 데스크탑: 루프백 콜백 주소(`http://127.0.0.1:47821/auth/callback`), 웹: 현재 페이지의 origin + pathname(쿼리·해시 제외).
   */
  getOAuthRedirectUrl: () => Promise<string>;
  /**
   * OAuth 인가 URL로 로그인을 시작한다. 설정된 Supabase origin의 `/auth/v1/authorize` URL만 허용하며,
   * 서버 설정이 없거나 허용되지 않은 URL이면 한글 메시지로 reject 한다.
   * 데스크탑: 루프백 수신을 연 뒤 시스템 브라우저로 열고, 콜백 URL 전체(쿼리 포함)를 반환한다. 3분 시간 초과·새 시도로 취소되면 null.
   * 웹: 페이지를 인가 URL로 이동시키며 resolve 하지 않는다(돌아온 페이지에서 code를 처리한다).
   */
  beginOAuth: (authorizeUrl: string) => Promise<string | null>;
}
