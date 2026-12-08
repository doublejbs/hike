import {
  acceptLocationFix,
  ANCHOR_RESET_CONSECUTIVE_FIXES,
  areFixesConsistent,
  isUsableFix,
  shouldResetAnchor,
} from '@shared/domain/field/LocationFilter';
import { createOffRouteStatus, updateOffRoute } from '@shared/domain/field/OffRouteDetector';
import type { OffRouteStatus } from '@shared/domain/field/OffRouteDetector';
import { computeRouteProgress } from '@shared/domain/field/RouteProgressCalculator';
import type { RouteProgressIndex } from '@shared/domain/field/RouteProgressCalculator';
import { computeBearing, computeDistance } from '@shared/domain/geo/GeoMath';
import type { LocationFix } from '@shared/model/LocationFix';
import type { RouteProgress } from '@shared/model/RouteProgress';

/** 계획 상세(현재 위치 화면) 메모리 상태 (앱을 다시 시작하면 사라진다 — 기록·복구는 하지 않는다) */
export interface HikingSession {
  /** 마지막으로 받은 위치 — 거른 점도 포함 (지도의 내 위치 점·정확도 원) */
  latestFix: LocationFix | null;
  /** 마지막 채택 점 (진행률·이탈 판정에 쓴 점) */
  acceptedFix: LocationFix | null;
  /**
   * 마지막 채택 점을 받은 기기 시각 (epoch ms, 기준점 다시 잡기 포함). 오래된 점 판정(STALE_FIX_MS)에 쓴다 —
   * GPS 측정 시각(timestampMs)은 기기 시계와 어긋날 수 있다. 채택 점이 없으면 null
   */
  acceptedAtMs: number | null;
  /** 마지막 채택 점 기준 진행률. 위치가 없거나 경로가 2점 미만이면 null */
  progress: RouteProgress | null;
  offRoute: OffRouteStatus;
  /** 진행 방향 (0–360°). 아직 모르면 null */
  heading: number | null;
  /**
   * 정확도는 통과했지만 채택 점 대비 속도·시각으로 버려진 최근 점들 (서로 맞는 연속 점만, 최대 3개).
   * 서로 맞는 점이 3개 모이면 채택 점이 튄 것으로 보고 기준점을 다시 잡는다 (docs/MobileSpec.md 12.2)
   */
  rejectedFixes: LocationFix[];
}

export interface HikingSessionUpdate {
  session: HikingSession;
  /** 이번 갱신에서 이탈로 바뀌었는지 (진동 1회) */
  didEnterOffRoute: boolean;
}

/** 두 채택 점이 이만큼(m) 이상 떨어져야 방위를 믿는다 — GPS 흔들림으로 방향이 돌지 않게 */
export const MIN_BEARING_DISTANCE_METERS = 3;

/** 마지막 채택 점을 받은 지 이보다 오래되면(ms) 주기 판정의 이탈 시간 세기를 멈추고 "위치 신호가 약합니다" 안내를 보인다 */
export const STALE_FIX_MS = 60_000;

const MS_PER_SECOND = 1000;

export const createHikingSession = (): HikingSession => ({
  latestFix: null,
  acceptedFix: null,
  acceptedAtMs: null,
  progress: null,
  offRoute: createOffRouteStatus(),
  heading: null,
  rejectedFixes: [],
});

/** 마지막 채택 점을 받은 뒤 지난 시간 (ms, 기기 시각 기준). 채택 점이 없으면 null */
export const getAcceptedFixAgeMs = (session: HikingSession, nowMs: number): number | null =>
  session.acceptedAtMs === null ? null : nowMs - session.acceptedAtMs;

/** 마지막 채택 점을 받은 지 STALE_FIX_MS보다 오래됐는지. 채택 점이 없으면 false */
export const isAcceptedFixStale = (session: HikingSession, nowMs: number): boolean => {
  const ageMs = getAcceptedFixAgeMs(session, nowMs);

  return ageMs !== null && ageMs > STALE_FIX_MS;
};

/**
 * 버려진 점을 기준점 다시 잡기 후보에 더한다.
 * 정확도부터 통과하지 못한 점은 후보를 바꾸지 않는다. 직전 후보와 맞지 않으면(시각 역행·초속 10 m 초과·간격 30초 초과)
 * 이 점부터 다시 센다. 최근 3개만 둔다
 */
export const trackRejectedFix = (rejectedFixes: LocationFix[], fix: LocationFix): LocationFix[] => {
  if (!isUsableFix(fix)) {
    return rejectedFixes;
  }

  const last = rejectedFixes[rejectedFixes.length - 1];

  if (last !== undefined && !areFixesConsistent([last, fix])) {
    return [fix];
  }

  return [...rejectedFixes, fix].slice(-ANCHOR_RESET_CONSECUTIVE_FIXES);
};

/**
 * 진행 방향: 기기가 준 heading이 있으면 그것, 없으면 직전 채택 점 → 이번 채택 점의 방위.
 * 둘 다 못 구하면(첫 점·너무 가까움) 이전 방향을 유지한다.
 */
export const resolveHeading = (
  fix: LocationFix,
  previousAccepted: LocationFix | null,
  isAccepted: boolean,
  previousHeading: number | null,
): number | null => {
  if (fix.heading !== null) {
    return fix.heading;
  }

  if (!isAccepted || previousAccepted === null) {
    return previousHeading;
  }

  if (computeDistance(previousAccepted, fix) < MIN_BEARING_DISTANCE_METERS) {
    return previousHeading;
  }

  return computeBearing(previousAccepted, fix);
};

/**
 * 새 위치 하나를 반영한다: 거르기(acceptLocationFix) → 진행률 → 이탈 판정.
 * 거른 점은 지도 표시(latestFix)만 바꾸고 진행률·이탈은 그대로 둔다.
 * 단, 버려진 점이 연속 3개 서로 맞으면(shouldResetAnchor) 마지막 점을 새 채택 점으로 삼는다. 이때도 직전 진행 거리를
 * 넘겨 근처 구간을 우선한다(왕복 경로에서 반대편 구간으로 건너뛰지 않게). 정말 멀리 튄 경우는 "범위 밖이 30 m 이상
 * 가까우면 범위 밖" 규칙이 처리한다.
 * nowMs는 점을 받은 기기 시각 — 채택 시각(acceptedAtMs)으로 저장한다.
 */
export const applyLocationFix = (
  session: HikingSession,
  fix: LocationFix,
  routeIndex: RouteProgressIndex | null,
  thresholdMeters: number,
  nowMs: number,
): HikingSessionUpdate => {
  const isAccepted = acceptLocationFix(session.acceptedFix, fix);
  const rejectedFixes = isAccepted ? [] : trackRejectedFix(session.rejectedFixes, fix);
  const isAnchorReset = !isAccepted && isUsableFix(fix) && shouldResetAnchor(rejectedFixes);

  if (!isAccepted && !isAnchorReset) {
    const heading = resolveHeading(fix, session.acceptedFix, false, session.heading);

    return { session: { ...session, latestFix: fix, heading, rejectedFixes }, didEnterOffRoute: false };
  }

  // 다시 잡을 때 방위는 바로 앞 후보 점 기준 (튄 채택 점과는 비교하지 않는다)
  const previousForHeading = isAnchorReset ? (rejectedFixes[rejectedFixes.length - 2] ?? null) : session.acceptedFix;
  const heading = resolveHeading(fix, previousForHeading, true, session.heading);
  const resetSession: HikingSession = {
    ...session,
    latestFix: fix,
    acceptedFix: fix,
    acceptedAtMs: nowMs,
    heading,
    rejectedFixes: [],
  };

  if (routeIndex === null) {
    return { session: resetSession, didEnterOffRoute: false };
  }

  const progress = computeRouteProgress(routeIndex, fix, session.progress?.distanceAlong ?? null, nowMs);
  const offRoute = updateOffRoute(session.offRoute, progress.distanceToRoute, nowMs, thresholdMeters);

  return {
    session: { ...resetSession, progress, offRoute: offRoute.status },
    didEnterOffRoute: offRoute.didEnterOffRoute,
  };
};

/**
 * 주기 판정 (docs/MobileSpec.md 12.4): 새 점이 오지 않아도 도착 예상 시각을 지금 + 남은 시간으로 다시 계산하고
 * (일몰 판정이 멈춘 시각에 묶이지 않게), 마지막 경로까지 거리로 이탈 지속 시간(30초)을 센다.
 * 마지막 채택 점을 받은 지 60초(STALE_FIX_MS)가 넘었으면 이탈 시간 세기만 건너뛴다 — 신호가 끊긴 동안 옛 위치로
 * 이탈을 선언하지 않는다. 진행률이 없으면 아무것도 바꾸지 않는다.
 */
export const applyOffRouteTick = (
  session: HikingSession,
  thresholdMeters: number,
  nowMs: number,
): HikingSessionUpdate => {
  if (session.progress === null) {
    return { session, didEnterOffRoute: false };
  }

  const progress: RouteProgress = {
    ...session.progress,
    arrivalMs: nowMs + session.progress.remainingDurationSeconds * MS_PER_SECOND,
  };

  if (isAcceptedFixStale(session, nowMs)) {
    return { session: { ...session, progress }, didEnterOffRoute: false };
  }

  const offRoute = updateOffRoute(session.offRoute, progress.distanceToRoute, nowMs, thresholdMeters);

  return { session: { ...session, progress, offRoute: offRoute.status }, didEnterOffRoute: offRoute.didEnterOffRoute };
};
