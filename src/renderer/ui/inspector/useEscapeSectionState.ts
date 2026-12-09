import type { MouseEvent } from 'react';
import { useEffect, useMemo } from 'react';
import type { EscapeRoute } from '@shared/model/EscapeRoute';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { isRouteOnGraph } from '@shared/domain/route/EscapeRoute';
import { resolveEscapeSeconds } from '@shared/domain/route/EscapeRouteTiming';
import { EscapeSectionMode } from '@renderer/model/EscapeSectionMode';
import { LoadState } from '@renderer/model/LoadState';
import {
  applyEscapeRoute,
  isEscapeUndoAvailable,
  resetEscapeRoutes,
  scheduleEscapeAnalysis,
  selectEscapeRoute,
  undoEscapeRoute,
} from '@renderer/service/EscapeRouteService';
import { selectSelectedEscapeRoute, useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import type { EscapeRowDisplay } from '@renderer/util/EscapeRouteDisplay';
import {
  ESCAPE_ALL_AT_EXIT_MESSAGE,
  ESCAPE_LOADING_MESSAGE,
  ESCAPE_NO_CHECKPOINT_MESSAGE,
  ESCAPE_NO_EXIT_MESSAGE,
  ESCAPE_WAITING_MESSAGE,
  buildEscapeRowDisplays,
  describeFarthestSummary,
  describeSelectionTitle,
  resolveEscapeSectionMode,
} from '@renderer/util/EscapeRouteDisplay';
import { isInsideButton } from '@renderer/util/SelectableTable';

/** 고른 행의 동작 영역 */
export interface EscapeSelectionDisplay {
  title: string;
  canApply: boolean;
}

const NO_ROUTES: EscapeRoute[] = [];

const MODE_MESSAGES: Partial<Record<EscapeSectionMode, string>> = {
  [EscapeSectionMode.WAITING]: ESCAPE_WAITING_MESSAGE,
  [EscapeSectionMode.LOADING]: ESCAPE_LOADING_MESSAGE,
  [EscapeSectionMode.NO_CHECKPOINT]: ESCAPE_NO_CHECKPOINT_MESSAGE,
  [EscapeSectionMode.ALL_AT_EXIT]: ESCAPE_ALL_AT_EXIT_MESSAGE,
  [EscapeSectionMode.NO_EXIT]: ESCAPE_NO_EXIT_MESSAGE,
};

/**
 * 경로 탭 "탈출로" 섹션 (F28-D): 확인 지점별 표, 가장 먼 지점 요약, 고른 행의 경로 바꾸기·되돌리기.
 * 경로·그래프·잠금·경로 분석 상태가 바뀌면 짧게 기다렸다 다시 계산하고(입력이 같으면 서비스가 건너뛴다),
 * 섹션이 사라지면 결과·지도 강조를 지운다.
 * 시간은 시간표(F27)를 쓸 수 있으면 페이스·짐·휴식을 반영한다 — 설정만 바뀌면 고도를 다시 받지 않는다
 */
export const useEscapeSectionState = () => {
  const { isAvailable } = usePaidFeature(PaidFeature.ESCAPE_ROUTE);
  const { isAvailable: isTimetableAvailable } = usePaidFeature(PaidFeature.TIMETABLE);
  const graph = useExploreStore((state) => state.graph);
  const pois = useExploreStore((state) => state.network?.pois);
  const waypoints = useRouteStore((state) => state.waypoints);
  const legs = useRouteStore((state) => state.legs);
  const analysisState = useRouteStore((state) => state.analysisState);
  const stats = useRouteStore((state) => state.stats);
  const settings = useRouteStore((state) => state.timetable);
  const status = useEscapeRouteStore((state) => state.status);
  const resultWaypoints = useEscapeRouteStore((state) => state.waypoints);
  const routes = useEscapeRouteStore((state) => state.routes);
  const checkpointCount = useEscapeRouteStore((state) => state.checkpointCount);
  const timings = useEscapeRouteStore((state) => state.timings);
  const selectedKey = useEscapeRouteStore((state) => state.selectedKey);
  const selected = useEscapeRouteStore(selectSelectedEscapeRoute);
  const undo = useEscapeRouteStore((state) => state.undo);

  useEffect(() => {
    scheduleEscapeAnalysis();
  }, [isAvailable, graph, pois, waypoints, legs, analysisState, stats]);

  // 섹션이 사라지면(다른 탭·산 해제) 진행 중인 계산을 버리고 지도 강조를 지운다
  useEffect(
    () => () => {
      resetEscapeRoutes();
    },
    [],
  );

  const isOnGraph = useMemo(() => isRouteOnGraph(graph, waypoints), [graph, waypoints]);
  // 경로가 막 바뀌어 아직 다시 계산하지 않은 결과는 보이지 않는다
  const isCurrent = resultWaypoints === waypoints;
  const visibleRoutes = isCurrent ? routes : NO_ROUTES;
  const mode = resolveEscapeSectionMode({
    hasRoute: legs.length > 0,
    isOnGraph,
    isAvailable,
    analysisState,
    status: isCurrent ? status : LoadState.LOADING,
    routes: visibleRoutes,
    checkpointCount: isCurrent ? checkpointCount : 0,
  });
  const paceSettings = isTimetableAvailable ? settings : null;
  const rows = useMemo<EscapeRowDisplay[]>(
    () => buildEscapeRowDisplays(visibleRoutes, timings, selectedKey, paceSettings),
    [visibleRoutes, timings, selectedKey, paceSettings],
  );

  const farthestIndex = visibleRoutes.findIndex((route) => route.isFarthest);
  const farthest = visibleRoutes[farthestIndex];
  const farthestTiming = timings[farthestIndex];
  const farthestSeconds =
    farthestTiming?.state === LoadState.READY && farthestTiming.timing
      ? resolveEscapeSeconds(farthestTiming.timing.toblerSeconds, paceSettings)
      : null;
  const summary =
    farthest && farthest.distance !== null ? describeFarthestSummary(farthest.distance, farthestSeconds) : null;
  const selectedRoute = isCurrent ? selected : null;
  const selection: EscapeSelectionDisplay | null = selectedRoute
    ? {
        title: describeSelectionTitle(selectedRoute),
        canApply: selectedRoute.exit !== null && selectedRoute.path.length > 0,
      }
    : null;
  const canUndo = isEscapeUndoAvailable(undo, waypoints);

  const handleSelectRow = (key: string) => {
    selectEscapeRoute(key);
  };

  // 마우스 편의용: 행 어디를 눌러도 고른다. 지점 버튼 안의 클릭은 버튼 핸들러가 맡으므로 건너뛴다
  const handleRowClick = (event: MouseEvent<HTMLTableRowElement>, key: string) => {
    if (isInsideButton(event.target)) {
      return;
    }

    selectEscapeRoute(key);
  };

  const handleApply = () => {
    if (selectedRoute) {
      applyEscapeRoute(selectedRoute);
    }
  };

  const handleUndo = () => {
    undoEscapeRoute();
  };

  return {
    mode,
    message: MODE_MESSAGES[mode] ?? null,
    rows,
    summary,
    selection,
    canUndo,
    isPaceApplied: paceSettings !== null,
    handleSelectRow,
    handleRowClick,
    handleApply,
    handleUndo,
  };
};
