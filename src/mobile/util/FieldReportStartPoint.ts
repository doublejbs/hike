import type { GeoPoint } from '@shared/model/GeoPoint';
import type { LocationFix } from '@shared/model/LocationFix';
import { isValidReportPoint } from '@shared/report/FieldReportRules';
import { FieldReportPointSource } from '@mobile/model/FieldReportPointSource';

/** 이 정확도(m) 이내의 위치만 제보 위치로 쓴다 */
export const FIELD_REPORT_MAX_ACCURACY_METERS = 100;
/** 이보다 오래된 위치는 쓰지 않는다 (ms) */
export const FIELD_REPORT_MAX_FIX_AGE_MS = 2 * 60_000;

export interface FieldReportStartPointInput {
  /** 마지막으로 받은 위치 (없으면 null) */
  fix: LocationFix | null;
  nowMs: number;
  /** 지도 가운데 (지도가 아직 없으면 null) */
  mapCenter: GeoPoint | null;
}

export interface FieldReportStartPoint {
  point: GeoPoint;
  source: FieldReportPointSource;
}

/**
 * 모바일 "제보" 버튼의 처음 위치 (docs/MobileSpec.md 16): 정확도 100 m 이내·2분 안의 최근 위치가 있으면 그 위치,
 * 없으면 지도 가운데(십자선 자리). 둘 다 없으면 null (십자선으로 고른다).
 */
export const resolveFieldReportStartPoint = ({
  fix,
  nowMs,
  mapCenter,
}: FieldReportStartPointInput): FieldReportStartPoint | null => {
  if (
    fix !== null &&
    Number.isFinite(fix.accuracy) &&
    fix.accuracy <= FIELD_REPORT_MAX_ACCURACY_METERS &&
    nowMs - fix.timestampMs <= FIELD_REPORT_MAX_FIX_AGE_MS
  ) {
    const point = { lng: fix.lng, lat: fix.lat };

    if (isValidReportPoint(point)) {
      return { point, source: FieldReportPointSource.LOCATION };
    }
  }

  if (isValidReportPoint(mapCenter)) {
    return { point: { lng: mapCenter.lng, lat: mapCenter.lat }, source: FieldReportPointSource.MAP_CENTER };
  }

  return null;
};
