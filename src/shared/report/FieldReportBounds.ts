/** 조회 경계 상자 (도). 조회 함수 ridgeline_list_field_reports의 인자와 같다 */
export interface FieldReportBounds {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

/** 이 줌 미만이면 조회하지 않는다 (목록을 비운다) */
export const FIELD_REPORT_MIN_ZOOM = 9;
/** 한 변의 최대 길이 (도). 서버도 넘으면 빈 결과를 준다 */
export const FIELD_REPORT_MAX_SPAN_DEGREES = 5;
/** 경계를 이 격자(도) 단위로 바깥쪽으로 넓힌다 — 조금 움직여도 같은 상자가 되어 다시 조회하지 않는다 */
export const FIELD_REPORT_GRID_DEGREES = 0.05;

/** 격자 칸 수 (부동소수 오차를 정수 칸으로 피한다) */
const MAX_SPAN_CELLS = Math.round(FIELD_REPORT_MAX_SPAN_DEGREES / FIELD_REPORT_GRID_DEGREES);
const LAT_LIMIT_CELLS = Math.round(90 / FIELD_REPORT_GRID_DEGREES);
const LNG_LIMIT_CELLS = Math.round(180 / FIELD_REPORT_GRID_DEGREES);
/** 격자 값을 소수 자릿수로 고정한다 (0.05° 격자 → 소수 2자리) */
const GRID_DECIMALS = 2;
/** 격자 경계에 딱 놓인 값이 부동소수 오차로 한 칸 넘어가지 않게 하는 여유 (칸 단위) */
const CELL_EPSILON = 1e-9;

interface CellRange {
  min: number;
  max: number;
}

const clampCell = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, value));

/**
 * 한 축의 화면 범위를 격자 칸으로 바깥쪽 반올림하고 범위 안으로 자른다.
 * 칸 수가 최대를 넘으면 화면 가운데를 중심으로 최대 칸 수만 남긴다.
 */
const toCellRange = (min: number, max: number, limitCells: number): CellRange | null => {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    return null;
  }

  let minCell = clampCell(Math.floor(min / FIELD_REPORT_GRID_DEGREES + CELL_EPSILON), limitCells);
  let maxCell = clampCell(Math.ceil(max / FIELD_REPORT_GRID_DEGREES - CELL_EPSILON), limitCells);

  if (maxCell === minCell) {
    if (maxCell < limitCells) {
      maxCell += 1;
    } else {
      minCell -= 1;
    }
  }

  if (maxCell - minCell > MAX_SPAN_CELLS) {
    const centerCell = Math.round((min + max) / 2 / FIELD_REPORT_GRID_DEGREES);

    minCell = clampCell(centerCell - MAX_SPAN_CELLS / 2, limitCells);
    maxCell = minCell + MAX_SPAN_CELLS;

    if (maxCell > limitCells) {
      maxCell = limitCells;
      minCell = maxCell - MAX_SPAN_CELLS;
    }
  }

  return { min: minCell, max: maxCell };
};

const toDegrees = (cell: number): number => Number((cell * FIELD_REPORT_GRID_DEGREES).toFixed(GRID_DECIMALS));

/**
 * 지도 화면 경계 → 조회 경계 상자. 줌 9 미만·경계가 비정상이면 null(조회하지 않는다).
 * 격자 단위로 바깥쪽으로 넓히고, 한 변이 5°를 넘으면 화면 가운데를 중심으로 5°로 자른다. 위도 ±90°·경도 ±180° 안으로 자른다.
 */
export const computeFieldReportQueryBounds = (view: FieldReportBounds, zoom: number): FieldReportBounds | null => {
  if (!Number.isFinite(zoom) || zoom < FIELD_REPORT_MIN_ZOOM) {
    return null;
  }

  const lat = toCellRange(view.minLat, view.maxLat, LAT_LIMIT_CELLS);
  const lng = toCellRange(view.minLng, view.maxLng, LNG_LIMIT_CELLS);

  if (!lat || !lng) {
    return null;
  }

  return { minLat: toDegrees(lat.min), minLng: toDegrees(lng.min), maxLat: toDegrees(lat.max), maxLng: toDegrees(lng.max) };
};

/** 같은 상자인지 비교하는 키 */
export const toFieldReportBoundsKey = (bounds: FieldReportBounds): string =>
  [bounds.minLat, bounds.minLng, bounds.maxLat, bounds.maxLng].join(',');

/** 점이 상자 안에 있는지 (새로 쓴 제보를 지금 목록에 넣을지) */
export const isPointInFieldReportBounds = (point: { lat: number; lng: number }, bounds: FieldReportBounds): boolean =>
  point.lat >= bounds.minLat && point.lat <= bounds.maxLat && point.lng >= bounds.minLng && point.lng <= bounds.maxLng;
