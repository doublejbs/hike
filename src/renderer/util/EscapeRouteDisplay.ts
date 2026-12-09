import type { EscapeRoute } from '@shared/model/EscapeRoute';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { toEscapeCheckpointKey } from '@shared/domain/route/EscapeRoute';
import { resolveEscapeSeconds } from '@shared/domain/route/EscapeRouteTiming';
import { EscapeSectionMode } from '@renderer/model/EscapeSectionMode';
import { LoadState } from '@renderer/model/LoadState';
import type { EscapeTimingEntry } from '@renderer/state/EscapeRouteStore';
import { formatDistance, formatDuration, formatElevation } from './Format';

/** 탈출로 분석(F28) 화면 문구 — 뷰·훅·서비스가 여기서만 가져다 쓴다 */

/** 섹션 제목 */
export const ESCAPE_SECTION_TITLE = '탈출로';
/** 시간표(F27) 페이스·짐·휴식을 시간에 반영했을 때 제목 옆 안내 */
export const ESCAPE_PACE_APPLIED_TEXT = '페이스·짐·휴식 반영';
/** 하산 지점 후보가 없거나 어디서도 닿지 못할 때 (F28-D) */
export const ESCAPE_NO_EXIT_MESSAGE = '근처에서 하산 지점을 찾지 못했습니다.';
/** 확인할 지점이 없을 때 (중간 경유점이 없고 500 m보다 짧은 경로) */
export const ESCAPE_NO_CHECKPOINT_MESSAGE = '경로가 짧아 탈출로를 확인할 지점이 없습니다.';
/** 확인 지점이 모두 하산 지점 위라(탈출 거리 0) 행이 없을 때 */
export const ESCAPE_ALL_AT_EXIT_MESSAGE = '확인할 지점이 모두 하산 지점에 있습니다.';
/** 경로 분석(고도)이 끝나기 전 */
export const ESCAPE_WAITING_MESSAGE = '경로 분석이 끝나면 탈출로를 계산합니다.';
/** 하산 지점을 찾는 중 */
export const ESCAPE_LOADING_MESSAGE = '하산 지점을 찾는 중…';
/** 행을 고르기 전 안내 */
export const ESCAPE_SELECT_HINT = '행을 고르면 지도에 탈출 경로를 보여 줍니다.';
/** 고른 행의 경로 바꾸기 버튼 */
export const ESCAPE_APPLY_BUTTON_TEXT = '여기서 하산하는 경로로 바꾸기';
/** 탈출로로 바꿀 수 없을 때 (경로가 그 사이 바뀜) */
export const ESCAPE_APPLY_FAILED_MESSAGE = '경로가 바뀌어 이 탈출로로 바꿀 수 없습니다. 탈출로를 다시 골라 주세요.';
/** 바꾼 뒤 되돌리기 안내와 버튼 */
export const ESCAPE_APPLIED_TEXT = '탈출로로 경로를 바꿨습니다.';
export const ESCAPE_UNDO_BUTTON_TEXT = '바꾸기 전 경로로 되돌리기';
/** 표 머리글 */
export const ESCAPE_TABLE_HEADERS = {
  point: '지점',
  exit: '하산 지점',
  distance: '거리',
  descent: '하강',
  time: '시간',
};
/** 경유점 행의 지점 칸 (번호 배지 옆) */
export const ESCAPE_WAYPOINT_POINT_TEXT = '경유';
/** 표에서 하산 지점에 닿지 못한 행 */
export const ESCAPE_UNREACHABLE_TEXT = '하산 지점 없음';
/** 고도를 받는 동안의 시간 자리 */
export const ESCAPE_TIME_LOADING_TEXT = '계산 중';
/** 고도를 받지 못한 행의 시간 자리와 그 설명 */
export const ESCAPE_NO_ELEVATION_TEXT = '고도 없음';
export const ESCAPE_NO_ELEVATION_TITLE = '고도 데이터를 받지 못해 하강·시간을 계산하지 못했습니다.';
/** 가장 먼 지점 배지 */
export const ESCAPE_FARTHEST_BADGE = '가장 멂';
export const ESCAPE_FARTHEST_LABEL = '하산이 가장 먼 지점';

const EMPTY_TEXT = '—';

/** 탈출로 표 한 줄의 표시 값 */
export interface EscapeRowDisplay {
  key: string;
  /** 경유점이면 배지 번호(1부터), 아니면 null */
  waypointNumber: number | null;
  /** 경유점이면 "경유", 아니면 "1.45 km 지점" */
  pointLabel: string;
  exitName: string;
  distance: string;
  descent: string;
  time: string;
  /** 시간 칸 설명 (고도를 받지 못한 행) */
  timeTitle: string | null;
  isFarthest: boolean;
  isSelected: boolean;
  isReachable: boolean;
  /** 지점 버튼의 스크린리더 설명 (하강·시간 포함) */
  ariaLabel: string;
}

/** 경유점이 아닌 확인 지점 이름: "1.45 km 지점" / "445 m 지점" */
export const formatCheckpointLabel = (distanceMeters: number): string => `${formatDistance(distanceMeters)} 지점`;

/** 경유점 확인 지점 이름: "2번 경유점" */
export const formatWaypointName = (waypointNumber: number): string => `${waypointNumber}번 경유점`;

/** 요약 한 줄: "가장 먼 지점에서 하산까지 1.00 km · 18m" (시간을 모르면 거리만) */
export const describeFarthestSummary = (distanceMeters: number, seconds: number | null): string => {
  const distance = `가장 먼 지점에서 하산까지 ${formatDistance(distanceMeters)}`;

  return seconds === null ? distance : `${distance} · ${formatDuration(seconds)}`;
};

/** 고른 행 동작 영역 제목: "○○까지 1.00 km" */
export const describeSelectionTitle = (route: EscapeRoute): string =>
  route.exit ? `${route.exit.name}까지 ${formatDistance(route.distance ?? 0)}` : ESCAPE_UNREACHABLE_TEXT;

interface RowValues {
  descent: string;
  time: string;
  timeTitle: string | null;
}

const resolveRowValues = (
  isReachable: boolean,
  entry: EscapeTimingEntry | undefined,
  paceSettings: TimetableSettings | null,
): RowValues => {
  if (!isReachable || !entry) {
    return { descent: EMPTY_TEXT, time: EMPTY_TEXT, timeTitle: null };
  }

  if (entry.state === LoadState.LOADING) {
    return { descent: '', time: ESCAPE_TIME_LOADING_TEXT, timeTitle: null };
  }

  if (entry.state === LoadState.ERROR) {
    return { descent: EMPTY_TEXT, time: ESCAPE_NO_ELEVATION_TEXT, timeTitle: ESCAPE_NO_ELEVATION_TITLE };
  }

  if (entry.state === LoadState.READY && entry.timing) {
    return {
      descent: formatElevation(entry.timing.descent),
      time: formatDuration(resolveEscapeSeconds(entry.timing.toblerSeconds, paceSettings)),
      timeTitle: null,
    };
  }

  return { descent: EMPTY_TEXT, time: EMPTY_TEXT, timeTitle: null };
};

/** 스크린리더용 지점 버튼 설명: "2번 경유점 (하산이 가장 먼 지점): 주차장 1.20 km, 하강 300 m, 시간 40m" */
const describeRowAriaLabel = (
  pointName: string,
  isFarthest: boolean,
  exitName: string,
  distance: string,
  values: RowValues,
): string => {
  const farthest = isFarthest ? ` (${ESCAPE_FARTHEST_LABEL})` : '';
  const descent = values.descent ? `, ${ESCAPE_TABLE_HEADERS.descent} ${values.descent}` : '';
  const time = `, ${ESCAPE_TABLE_HEADERS.time} ${values.timeTitle ?? values.time}`;

  return `${pointName}${farthest}: ${exitName} ${distance}${descent}${time}`;
};

/** 표 행 표시 값. timings는 routes와 같은 순서, paceSettings는 시간표를 쓸 수 있을 때만 */
export const buildEscapeRowDisplays = (
  routes: readonly EscapeRoute[],
  timings: readonly EscapeTimingEntry[],
  selectedKey: string | null,
  paceSettings: TimetableSettings | null,
): EscapeRowDisplay[] =>
  routes.map((route, index) => {
    const key = toEscapeCheckpointKey(route.checkpoint);
    const isReachable = route.exit !== null && route.distance !== null;
    const waypointNumber = route.checkpoint.waypointIndex === null ? null : route.checkpoint.waypointIndex + 1;
    const pointLabel = waypointNumber === null ? formatCheckpointLabel(route.checkpoint.distance) : ESCAPE_WAYPOINT_POINT_TEXT;
    const pointName = waypointNumber === null ? pointLabel : formatWaypointName(waypointNumber);
    const exitName = route.exit?.name ?? ESCAPE_UNREACHABLE_TEXT;
    const distance = route.distance === null ? EMPTY_TEXT : formatDistance(route.distance);
    const values = resolveRowValues(isReachable, timings[index], paceSettings);

    return {
      key,
      waypointNumber,
      pointLabel,
      exitName,
      distance,
      ...values,
      isFarthest: route.isFarthest,
      isSelected: key === selectedKey,
      isReachable,
      ariaLabel: describeRowAriaLabel(pointName, route.isFarthest, exitName, distance, values),
    };
  });

interface EscapeSectionModeInput {
  hasRoute: boolean;
  isOnGraph: boolean;
  isAvailable: boolean;
  /** 경로 분석 상태 */
  analysisState: LoadState;
  /** 탈출로 분석 상태 */
  status: LoadState;
  routes: readonly EscapeRoute[];
  /** 결과를 만들 때의 확인 지점 수 (탈출 거리 0으로 빠진 지점 포함) */
  checkpointCount: number;
}

/** 섹션 표시 방식 (F28-D): 경로 없음·그래프 밖은 숨김, 잠김은 잠금 뷰, 분석 중은 안내. 행이 없으면 확인 지점이 없었는지·모두 하산 지점 위였는지 가른다 */
export const resolveEscapeSectionMode = ({
  hasRoute,
  isOnGraph,
  isAvailable,
  analysisState,
  status,
  routes,
  checkpointCount,
}: EscapeSectionModeInput): EscapeSectionMode => {
  if (!hasRoute || !isOnGraph) {
    return EscapeSectionMode.HIDDEN;
  }

  if (!isAvailable) {
    return EscapeSectionMode.LOCKED;
  }

  if (analysisState !== LoadState.READY) {
    return EscapeSectionMode.WAITING;
  }

  if (status !== LoadState.READY) {
    return EscapeSectionMode.LOADING;
  }

  if (routes.length === 0) {
    return checkpointCount > 0 ? EscapeSectionMode.ALL_AT_EXIT : EscapeSectionMode.NO_CHECKPOINT;
  }

  return routes.some((route) => route.exit !== null) ? EscapeSectionMode.READY : EscapeSectionMode.NO_EXIT;
};
