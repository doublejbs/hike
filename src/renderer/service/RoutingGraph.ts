import {
  EAST_WEST_TRAIL_LINK_METERS,
  buildEastWestTrailRoutingTrails,
} from '@shared/domain/eastwesttrail/EastWestTrailRouting';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { addLinkedTrails, buildTrailGraph } from '@shared/domain/route/TrailGraph';
import type { Trail } from '@shared/model/Trail';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { useExploreStore } from '@renderer/state/ExploreStore';

/** 경로 작성 그래프: 등산로 + 불러온 동서트레일 구간 (동서트레일 선 위에서도 경로를 그릴 수 있게) */
export const buildRoutingGraph = (trails: Trail[]): TrailGraph => {
  const graph = buildTrailGraph(trails);
  const { sections } = useEastWestTrailStore.getState();

  if (sections.length > 0) {
    addLinkedTrails(graph, buildEastWestTrailRoutingTrails(sections), EAST_WEST_TRAIL_LINK_METERS);
  }

  return graph;
};

/** 동서트레일 데이터가 뒤늦게 들어왔을 때 지금 등산로 네트워크로 그래프를 다시 만든다 */
export const refreshRoutingGraph = (): void => {
  const { network, networkState, setNetwork } = useExploreStore.getState();

  if (network) {
    setNetwork(network, buildRoutingGraph(network.trails), networkState);
  }
};
