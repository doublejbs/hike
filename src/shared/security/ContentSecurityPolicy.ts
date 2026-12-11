import { COMMONS_IMAGE_HOSTS } from '../domain/photo/CommonsParser';
import {
  COMMONS_API_URL,
  NOMINATIM_URL,
  OPEN_METEO_URL,
  WEB_OVERPASS_ENDPOINTS,
  collectOrigins,
} from '../service/DataEndpoints';

/** 위성영상(Esri) 타일 호스트 */
const SATELLITE_TILE_HOST = 'https://server.arcgisonline.com';
/**
 * DEM(AWS Terrain Tiles) 버킷 경로. s3.amazonaws.com 전체가 아니라 이 버킷 경로만 허용한다(끝의 `/`는 경로 접두사 일치).
 * MapLibre(raster-dem, 만료 갱신용 fetch)와 ElevationSampler(fetch) 모두 fetch로 받으므로 connect-src에만 둔다.
 */
const ELEVATION_TILE_SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/';
/** MapLibre 데모 글리프·스타일 호스트 */
const MAP_ASSET_HOSTS = ['https://demotiles.maplibre.org'];
/** 일반 지도·지명 벡터 타일 호스트 (OpenFreeMap — TileJSON·타일 모두 fetch로 받으므로 connect-src에만 둔다) */
const BASE_MAP_TILE_HOST = 'https://tiles.openfreemap.org';
/** 현장 사진 썸네일 호스트 (이미지만 허용, connect-src에는 넣지 않는다) */
const PHOTO_HOSTS = COMMONS_IMAGE_HOSTS.map((host) => `https://${host}`);
const IMG_SOURCES = ["'self'", 'data:', 'blob:', SATELLITE_TILE_HOST, ...PHOTO_HOSTS];
const CONNECT_SOURCES = [
  "'self'",
  SATELLITE_TILE_HOST,
  ELEVATION_TILE_SOURCE,
  ...MAP_ASSET_HOSTS,
  BASE_MAP_TILE_HOST,
];
/**
 * production 스타일 정책: 스타일시트는 앱 파일만, 인라인 `<style>` 요소는 막고 style 속성만 허용한다.
 * (빌드본에 인라인 `<style>`이 없음을 확인함 — CSS는 모두 추출된 파일이고, MapLibre·React는 style 속성/CSSOM만 쓴다.
 * index.html 루트의 style 속성 때문에 style-src-attr을 둔다)
 */
const PRODUCTION_STYLE_DIRECTIVES = ["style-src 'self'", "style-src-attr 'unsafe-inline'"];
/** dev 서버는 CSS를 HMR로 `<style>` 요소에 넣으므로 인라인을 허용한다 */
const DEV_STYLE_DIRECTIVES = ["style-src 'self' 'unsafe-inline'"];
const DIRECTIVE_SEPARATOR = '; ';
/** 웹 빌드는 데이터 API도 브라우저가 직접 호출하므로 실제 호출 대상 호스트만 더한다 */
const WEB_DATA_SOURCES = collectOrigins([
  ...WEB_OVERPASS_ENDPOINTS,
  OPEN_METEO_URL,
  NOMINATIM_URL,
  COMMONS_API_URL,
]);
/**
 * 웹 빌드에만 더하는 지시문 (meta로 전달 가능한 것만).
 * frame-ancestors(클릭재킹 방지)는 meta로 전달할 수 없으므로 정적 호스팅의 응답 헤더로 설정해야 한다.
 */
const WEB_EXTRA_DIRECTIVES = ["object-src 'none'", "base-uri 'self'", "form-action 'none'"];

/**
 * 포트원 V2 브라우저 SDK 스크립트 origin (https://cdn.portone.io/v2/browser-sdk.js). SDK가 결제사별 드라이버 스크립트도
 * 같은 origin(`/drivers`)에서 불러온다. 웹 결제창(F14)에만 쓰므로 웹 정책에만 넣는다 — 데스크탑은 결제창을 앱 안에서 열지 않는다.
 */
export const PORTONE_SDK_ORIGIN = 'https://cdn.portone.io';
/**
 * SDK가 요청(fetch: 발급 준비·상태 확인)하고 결제창 iframe(PC iframe 방식 결제사)으로 띄우는 포트원 결제 서버
 * (SDK 1.36.1 소스의 CHECKOUT_SERVER, 2026-12-10 확인). SDK의 오류 수집(Sentry) 요청은 결제에 필요 없어 넣지 않는다.
 * 결제사 드라이버가 결제사 도메인을 직접 부르는 경우는 결제사가 정해진 뒤 실제 결제창의 CSP 위반을 보고 더한다.
 */
export const PORTONE_CHECKOUT_ORIGIN = 'https://checkout-service.prod.iamport.co';

/**
 * connect-src에 더할 Supabase origin 목록. origin 형식(http·https, 경로·쿼리 없음)이 아니면 무시한다 —
 * 호출부가 parseCloudConfig로 검증한 값을 넘기지만, 정책 문자열에 다른 지시문이 섞이지 않도록 한 번 더 확인한다.
 */
const toCloudConnectSources = (cloudOrigin: string | undefined): string[] => {
  if (cloudOrigin === undefined || cloudOrigin === '') {
    return [];
  }

  let url: URL;

  try {
    url = new URL(cloudOrigin);
  } catch {
    return [];
  }

  const isHttp = url.protocol === 'https:' || url.protocol === 'http:';

  return isHttp && url.origin === cloudOrigin ? [cloudOrigin] : [];
};

interface DirectiveOptions {
  /** dev 서버 origin·HMR 소켓. 있으면 React refresh preamble 인라인 스크립트를 허용한다 */
  devSources?: string[];
  /** connect-src에 더할 호스트 (웹의 데이터 API, Supabase origin, 결제 SDK) */
  extraConnectSources?: string[];
  /** script-src에 더할 origin (웹의 결제 SDK) */
  extraScriptSources?: string[];
  /** frame-src (없으면 지시문을 넣지 않아 child-src를 따른다) */
  frameSources?: string[];
}

/**
 * 앱 문서의 CSP 지시문 목록. main 프로세스의 응답 헤더와 production 빌드의 meta 태그가 함께 쓴다.
 * devSources가 있으면(dev 서버) React refresh preamble 인라인 스크립트와 HMR 연결을 허용한다.
 * meta로 전달할 수 없는 지시문(frame-ancestors 등)은 넣지 않는다.
 */
const buildContentSecurityPolicyDirectives = ({
  devSources = [],
  extraConnectSources = [],
  extraScriptSources = [],
  frameSources = [],
}: DirectiveOptions): string[] => {
  const isDev = devSources.length > 0;
  const scriptSources = [...(isDev ? ["'self'", "'unsafe-inline'"] : ["'self'"]), ...extraScriptSources];
  const frameDirectives = frameSources.length > 0 ? [`frame-src ${frameSources.join(' ')}`] : [];

  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    ...(isDev ? DEV_STYLE_DIRECTIVES : PRODUCTION_STYLE_DIRECTIVES),
    `img-src ${IMG_SOURCES.join(' ')}`,
    `connect-src ${[...CONNECT_SOURCES, ...extraConnectSources, ...devSources].join(' ')}`,
    "worker-src 'self' blob:",
    'child-src blob:',
    ...frameDirectives,
    "font-src 'self' data:",
  ];
};

/**
 * 데스크탑 정책 (데이터 API는 main 프로세스가 호출하므로 connect-src에 넣지 않는다).
 * cloudOrigin(설정된 Supabase origin)을 주면 connect-src에 그 origin 하나만 더한다(Realtime 미사용 — wss: 없음).
 */
export const buildContentSecurityPolicy = (devSources: string[] = [], cloudOrigin?: string): string =>
  buildContentSecurityPolicyDirectives({
    devSources,
    extraConnectSources: toCloudConnectSources(cloudOrigin),
  }).join(DIRECTIVE_SEPARATOR);

interface WebDirectiveOptions {
  /** 설정된 Supabase origin (connect-src) */
  cloudOrigin?: string;
  /** 웹 대상 뒤 connect-src에 더할 origin (모바일의 공개 웹 origin) */
  extraConnectSources?: string[];
  /** 포트원 결제 SDK(script-src·frame-src·connect-src)를 허용할지. 웹만 true — 모바일은 앱 안 결제가 없다 */
  allowsPayments: boolean;
}

/** 웹·모바일 정책 지시문 (웹 데이터 API 호스트 + 웹 추가 지시문 공통) */
const buildWebDirectives = ({
  cloudOrigin,
  extraConnectSources = [],
  allowsPayments,
}: WebDirectiveOptions): string[] => [
  ...buildContentSecurityPolicyDirectives({
    extraConnectSources: [
      ...WEB_DATA_SOURCES,
      ...(allowsPayments ? [PORTONE_CHECKOUT_ORIGIN] : []),
      ...toCloudConnectSources(cloudOrigin),
      ...extraConnectSources,
    ],
    extraScriptSources: allowsPayments ? [PORTONE_SDK_ORIGIN] : [],
    frameSources: allowsPayments ? [PORTONE_CHECKOUT_ORIGIN] : [],
  }),
  ...WEB_EXTRA_DIRECTIVES,
];

/**
 * 웹(정적 호스팅) 빌드 정책: 데스크탑 정책 + 데이터 API 호스트(connect-src) + object-src·base-uri·form-action 제한
 * + 포트원 결제 SDK(script-src: SDK origin, frame-src·connect-src: 포트원 결제 서버).
 * cloudOrigin(설정된 Supabase origin)을 주면 connect-src에 그 origin 하나만 더한다(wss: 없음).
 * dev 서버에는 넣지 않는다(HMR) — vite.web.config.ts가 build에서만 meta로 넣는다.
 */
export const buildWebContentSecurityPolicy = (cloudOrigin?: string): string =>
  buildWebDirectives({ cloudOrigin, allowsPayments: true }).join(DIRECTIVE_SEPARATOR);

/**
 * connect-src에 더할 공개 웹 origin(VITE_PUBLIC_SITE_URL의 origin — 국내 등산로 타일 F17).
 * https origin 형식(경로·쿼리 없음)이 아니면 무시한다 — 정책 문자열에 다른 지시문이 섞이지 않도록 확인한다.
 */
const toPublicSiteConnectSources = (publicSiteOrigin: string | undefined): string[] =>
  toCloudConnectSources(publicSiteOrigin).filter((source) => source.startsWith('https:'));

/**
 * 모바일 앱(Capacitor WebView) 정책: 웹 정책에서 포트원 결제 허용(script-src·frame-src·connect-src)을 빼고
 * 공개 웹 origin(connect-src, 국내 등산로 타일)을 더한 것. 모바일은 앱 안 결제가 없다.
 * 모바일은 페이지 주소가 앱 내부(capacitor://localhost 등)라 등산로 타일을 공개 웹 주소에서 받는다.
 * cloudOrigin(설정된 Supabase origin)은 웹 정책과 같이 connect-src에 더한다.
 */
export const buildMobileContentSecurityPolicy = (cloudOrigin?: string, publicSiteOrigin?: string): string =>
  buildWebDirectives({
    cloudOrigin,
    extraConnectSources: toPublicSiteConnectSources(publicSiteOrigin),
    allowsPayments: false,
  }).join(DIRECTIVE_SEPARATOR);
