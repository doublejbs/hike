import type { Trail } from '../../model/Trail';
import { TrailKind } from '../../model/TrailKind';
import type { EastWestTrailSection } from './EastWestTrail';

/** 경로 작성 그래프에 넣는 동서트레일 길·노드 id 접두사 */
export const EAST_WEST_TRAIL_ROUTING_ID_PREFIX = 'ewt-route/';
/** 동서트레일 점을 기존 등산로 노드와 잇는 최대 거리 (m) */
export const EAST_WEST_TRAIL_LINK_METERS = 30;

/** 좌표가 같은 점은 같은 노드 — 이어지는 구간의 끝점·시작점이 하나로 합쳐진다 */
const toNodeId = ([lng, lat]: [number, number]): string => `${EAST_WEST_TRAIL_ROUTING_ID_PREFIX}${lng},${lat}`;

/** 동서트레일 구간 선형을 경로 작성 그래프용 길로 바꾼다 (지도에 그리는 등산로 목록에는 넣지 않는다) */
export const buildEastWestTrailRoutingTrails = (sections: readonly EastWestTrailSection[]): Trail[] =>
  sections.map((section) => ({
    id: `${EAST_WEST_TRAIL_ROUTING_ID_PREFIX}${section.number}`,
    kind: TrailKind.PATH,
    points: section.path.map(([lng, lat]) => ({ lng, lat })),
    nodeIds: section.path.map(toNodeId),
  }));
