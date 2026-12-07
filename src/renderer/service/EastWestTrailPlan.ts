import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import {
  EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX,
  formatEastWestTrailTitle,
  toEastWestTrailMountainId,
} from '@shared/domain/eastwesttrail/EastWestTrail';
import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { formatEastWestTrailRegions, formatEastWestTrailRouteName } from '@renderer/util/EastWestTrailFormat';

/** 동서트레일 구간을 고정 경로로 열 때 쓰는 값 (F19) */
export interface EastWestTrailRoute {
  /** 임시 산 (`ewt-N` — 즐겨찾기·최근 본 산 대상 아님) */
  mountain: Mountain;
  name: string;
  /** 고도 0 — DEM에서 샘플링한다 */
  path: ElevatedPoint[];
  /** 시작·끝 두 점 */
  waypoints: GeoPoint[];
}

const toGeoPoint = ([lng, lat]: [number, number]): GeoPoint => ({ lng, lat });

/** 구간 → 임시 산·경로 이름·경로·웨이포인트. 정상 자리는 path 가운데 점(floor(length / 2)) */
export const buildEastWestTrailRoute = (section: EastWestTrailSection): EastWestTrailRoute => {
  const points = section.path.map(toGeoPoint);
  // isEastWestTrailData가 path 점 2개 이상을 보장한다
  const first = points[0]!;
  const last = points.at(-1)!;
  const middle = points[Math.floor(points.length / 2)]!;

  return {
    mountain: {
      id: toEastWestTrailMountainId(section.number),
      name: formatEastWestTrailTitle(section),
      region: formatEastWestTrailRegions(section),
      elevation: 0,
      summit: middle,
    },
    name: formatEastWestTrailRouteName(section),
    path: points.map((point) => ({ ...point, elevation: 0 })),
    waypoints: [first, last],
  };
};

/** 지도 클릭으로 동서트레일 구간을 열지 정할 때 보는 현재 상태 */
export interface EastWestTrailMapClickState {
  /** 현재 탐색 중인 산 id (없으면 null) */
  mountainId: string | null;
  /** 경로(경유점·경로 좌표)가 있는지 */
  hasRoute: boolean;
  /** 저장한 계획과 연결돼 있으면 그 id */
  planId: string | null;
}

/**
 * 지도에서 동서트레일 선을 눌렀을 때 구간을 열어도 되는지 (F19).
 * 경로가 없거나, 지금 경로가 저장하지 않은 동서트레일 구간일 때만 연다 — 그린 경로·GPX·저장한 계획을 실수로 잃지 않게
 */
export const canOpenEastWestTrailFromMap = ({ mountainId, hasRoute, planId }: EastWestTrailMapClickState): boolean => {
  if (!hasRoute) {
    return true;
  }

  return planId === null && mountainId !== null && mountainId.startsWith(EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX);
};
