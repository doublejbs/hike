import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { formatDateTime, formatDistance, formatDuration, formatElevation } from '@renderer/util/Format';
import { computePlanStats } from './MobileRouteStats';

/** 계획 상세 통계 문구 */
export interface PlanDetailSummary {
  distanceText: string;
  ascentText: string;
  descentText: string;
  /** 예상 소요 시간 (Tobler · 휴식 제외) */
  durationText: string;
  /** 출발 일시 "12.05 (토) 07:00". 해석할 수 없으면 "—" */
  departureText: string;
  /** 출발 일시 + 예상 시간. 출발 일시나 경로가 없으면 "—" */
  arrivalText: string;
}

/** 경로 전체를 담는 경계 [[서, 남], [동, 북]] */
export type PathBounds = [[number, number], [number, number]];

const EMPTY_TEXT = '—';
const MS_PER_SECOND = 1000;

/** 계획 상세 통계 (데스크탑 인스펙터와 같은 RouteStats 계산·Format 함수 재사용, 출발 일시 기준 도착 예상) */
export const summarizePlanDetail = (plan: RoutePlan): PlanDetailSummary => {
  const departureMs = Date.parse(plan.departure);
  const departureText = Number.isNaN(departureMs) ? EMPTY_TEXT : formatDateTime(new Date(departureMs));

  const stats = computePlanStats(plan.path);

  if (stats === null) {
    return {
      distanceText: EMPTY_TEXT,
      ascentText: EMPTY_TEXT,
      descentText: EMPTY_TEXT,
      durationText: EMPTY_TEXT,
      departureText,
      arrivalText: EMPTY_TEXT,
    };
  }

  const arrivalText = Number.isNaN(departureMs)
    ? EMPTY_TEXT
    : formatDateTime(new Date(departureMs + stats.durationSeconds * MS_PER_SECOND));

  return {
    distanceText: formatDistance(stats.distance),
    ascentText: `+${formatElevation(stats.ascent)}`,
    descentText: `−${formatElevation(stats.descent)}`,
    durationText: formatDuration(stats.durationSeconds),
    departureText,
    arrivalText,
  };
};

/** 지도 맞춤용 경로 경계. 유효한 점이 없으면 null */
export const computePathBounds = (path: ElevatedPoint[]): PathBounds | null => {
  const points = path.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  const first = points[0];

  if (!first) {
    return null;
  }

  let west = first.lng;
  let east = first.lng;
  let south = first.lat;
  let north = first.lat;

  for (const point of points) {
    west = Math.min(west, point.lng);
    east = Math.max(east, point.lng);
    south = Math.min(south, point.lat);
    north = Math.max(north, point.lat);
  }

  return [
    [west, south],
    [east, north],
  ];
};
