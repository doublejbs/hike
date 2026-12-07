import { OffRouteState } from '../../model/OffRouteState';

/** 기준 이상 거리가 이만큼 이어지면 이탈로 본다 (ms) */
export const OFF_ROUTE_DURATION_MS = 30_000;

/** 이탈 해제 거리 = 기준 × 이 비율 (경계에서 깜빡이지 않게) */
export const OFF_ROUTE_RELEASE_RATIO = 0.6;

/** 고를 수 있는 이탈 기준 (m) */
export const OFF_ROUTE_THRESHOLD_OPTIONS: readonly number[] = [30, 50, 100];

/** 기본 이탈 기준 (m) */
export const DEFAULT_OFF_ROUTE_THRESHOLD_METERS = 50;

/** 이탈 판정 상태 기계의 상태 */
export interface OffRouteStatus {
  state: OffRouteState;
  /** 이탈 의심을 시작한 시각 (ms). 의심·이탈 중에만 값이 있다 */
  suspectSinceMs: number | null;
}

interface OffRouteUpdate {
  status: OffRouteStatus;
  /** 이번 갱신에서 이탈로 바뀌었는지 (알림은 이때 한 번만) */
  didEnterOffRoute: boolean;
}

const ON_ROUTE_STATUS: OffRouteStatus = { state: OffRouteState.ON_ROUTE, suspectSinceMs: null };

/** 처음 상태 (경로 위) */
export const createOffRouteStatus = (): OffRouteStatus => ({ ...ON_ROUTE_STATUS });

const unchanged = (status: OffRouteStatus): OffRouteUpdate => ({ status, didEnterOffRoute: false });

const toOnRoute = (): OffRouteUpdate => ({ status: createOffRouteStatus(), didEnterOffRoute: false });

/**
 * 채택한 위치의 경로까지 거리로 이탈 상태를 갱신한다.
 * - 경로 위: 거리가 기준 이상이면 의심 시작
 * - 의심: 기준 아래로 돌아오면 경로 위, 의심 시작 후 30초 이상 기준 이상이면 이탈(didEnterOffRoute = true)
 * - 이탈: 기준 × 0.6 이하로 돌아와야 경로 위
 * 거리가 숫자가 아니면 상태를 바꾸지 않는다
 */
export const updateOffRoute = (
  status: OffRouteStatus,
  distanceToRoute: number,
  nowMs: number,
  thresholdMeters: number,
): OffRouteUpdate => {
  if (Number.isNaN(distanceToRoute) || !Number.isFinite(nowMs)) {
    return unchanged(status);
  }

  const isBeyondThreshold = distanceToRoute >= thresholdMeters;

  if (status.state === OffRouteState.OFF_ROUTE) {
    if (distanceToRoute <= thresholdMeters * OFF_ROUTE_RELEASE_RATIO) {
      return toOnRoute();
    }

    return unchanged(status);
  }

  if (!isBeyondThreshold) {
    return status.state === OffRouteState.ON_ROUTE ? unchanged(status) : toOnRoute();
  }

  if (status.state === OffRouteState.ON_ROUTE || status.suspectSinceMs === null) {
    return { status: { state: OffRouteState.SUSPECT, suspectSinceMs: nowMs }, didEnterOffRoute: false };
  }

  if (nowMs - status.suspectSinceMs >= OFF_ROUTE_DURATION_MS) {
    return { status: { state: OffRouteState.OFF_ROUTE, suspectSinceMs: status.suspectSinceMs }, didEnterOffRoute: true };
  }

  return unchanged(status);
};

const toThresholdCandidate = (value: unknown): number => {
  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    return Number(value.trim());
  }

  return Number.NaN;
};

/** 저장된 이탈 기준 값을 읽는다. 고를 수 있는 값(숫자 또는 숫자 문자열)이 아니면 기본값 */
export const parseOffRouteThreshold = (value: unknown): number => {
  const candidate = toThresholdCandidate(value);

  return OFF_ROUTE_THRESHOLD_OPTIONS.includes(candidate) ? candidate : DEFAULT_OFF_ROUTE_THRESHOLD_METERS;
};
