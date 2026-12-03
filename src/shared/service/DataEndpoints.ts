const KUMI_OVERPASS_ENDPOINT = 'https://overpass.kumi.systems/api/interpreter';

/** Overpass 기본 서버 → 미러 순 (시차 헤징 순서) */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  KUMI_OVERPASS_ENDPOINT,
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
/**
 * 웹(브라우저 fetch)에서 쓰는 Overpass 미러. 응답에 `Access-Control-Allow-Origin`이 확인된 곳만 둔다.
 * (단순 요청: POST + form-urlencoded + Accept JSON이라 사전 요청(preflight)은 없다)
 * overpass.kumi.systems는 2026-12-03 확인 시 응답이 오지 않아(TLS 연결 후 무응답) CORS 헤더를 확인하지 못해 제외했다.
 * 다시 확인되면 이 필터를 없앤다 (CSP connect-src도 이 목록을 따른다).
 */
export const WEB_OVERPASS_ENDPOINTS = OVERPASS_ENDPOINTS.filter(
  (endpoint) => endpoint !== KUMI_OVERPASS_ENDPOINT,
);
export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const COMMONS_API_URL = 'https://commons.wikimedia.org/w/api.php';

/** URL 목록의 origin(`https://host`)을 중복 없이 돌려준다 (CSP connect-src용) */
export const collectOrigins = (urls: string[]): string[] => [
  ...new Set(urls.map((url) => new URL(url).origin)),
];
