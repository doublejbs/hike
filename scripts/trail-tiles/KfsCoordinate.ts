import proj4 from 'proj4';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import { isRecord } from '../../src/shared/util/TypeGuard';

/** ITRF2000 TM 중부원점 (GRS80, 원점 위도 38°, 중앙 자오선 127°, 가산 동 200000 m·북 600000 m, 축척 1) */
const KFS_TM_DEFINITION =
  '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs';

const WGS84_DEFINITION = 'EPSG:4326';
const GEOGRAPHIC_WKID = 4326;
const GEOGRAPHIC_WKT_PREFIX = 'GEOGCS';

/** 변환 결과가 이 범위 밖이면 버린다 (한국 주변) */
const MIN_LAT = 32;
const MAX_LAT = 39.5;
const MIN_LNG = 124;
const MAX_LNG = 132;

const tmConverter = proj4(KFS_TM_DEFINITION, WGS84_DEFINITION);

/** TM 좌표를 [경도, 위도]로. 투영 범위를 크게 벗어나 proj4가 던지면 NaN */
const projectTm = (x: number, y: number): number[] => {
  try {
    return tmConverter.forward([x, y]);
  } catch {
    return [Number.NaN, Number.NaN];
  }
};

/** spatialReference가 경위도(wkid 4326 또는 GEOGCS WKT)인지 */
const checkGeographic = (spatialReference: unknown): boolean => {
  if (!isRecord(spatialReference)) {
    return false;
  }

  if (spatialReference.wkid === GEOGRAPHIC_WKID || spatialReference.latestWkid === GEOGRAPHIC_WKID) {
    return true;
  }

  const { wkt } = spatialReference;

  return typeof wkt === 'string' && wkt.trim().toUpperCase().startsWith(GEOGRAPHIC_WKT_PREFIX);
};

const checkInRange = (lng: number, lat: number): boolean =>
  Number.isFinite(lng) &&
  Number.isFinite(lat) &&
  lat >= MIN_LAT &&
  lat <= MAX_LAT &&
  lng >= MIN_LNG &&
  lng <= MAX_LNG;

/** 산림청 Esri JSON 좌표 하나를 경위도로 바꾼다. 경위도 좌표계면 그대로(x=경도, y=위도), 범위 밖이면 null */
export const convertKfsPoint = (x: number, y: number, spatialReference: unknown): GeoPoint | null => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  if (checkGeographic(spatialReference)) {
    return checkInRange(x, y) ? { lng: x, lat: y } : null;
  }

  const [lng, lat] = projectTm(x, y);

  if (lng === undefined || lat === undefined || !checkInRange(lng, lat)) {
    return null;
  }

  return { lng, lat };
};
