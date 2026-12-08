import type { DaylightPlan } from '@shared/model/DaylightPlan';
import type { Mountain } from '@shared/model/Mountain';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import type { Timetable } from '@shared/model/Timetable';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { buildTimetable, interpolateTimetableElapsed } from '@shared/domain/route/Timetable';
import type { LatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { computeLatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { planDaylightSafely } from '@shared/domain/sun/DaylightPlanner';
import { LoadState } from '@renderer/model/LoadState';
import { formatClockWithDayOffset } from './Format';
import { sampleProfileAt } from './ProfileMath';

/** 해가 떠 있는 동안 끝낼 수 없을 때의 "늦어도 출발" 자리 문구 (F27-C) */
export const LATEST_DEPARTURE_IMPOSSIBLE_TEXT = '하루 안에 마치기 어렵습니다';

export interface RouteScheduleInput {
  mountain: Mountain | null;
  /** 경로 전체 통계 (Tobler 이동 시간) */
  stats: RouteStats | null;
  legStats: readonly RouteStats[];
  /** 지금 경유점 수 — 구간 수 + 1과 다르면(분석 중) 시간표를 만들지 않는다 */
  waypointCount: number;
  /**
   * 경로 분석 상태 — READY가 아니면 시간표를 만들지 않는다.
   * 뒤집기처럼 경유점 수가 그대로인 편집 직후에는 legStats가 분석이 끝날 때까지 옛 순서라 머묾 배열과 어긋난다
   */
  analysisState: LoadState;
  /** 출발 일시 ISO 8601 */
  departure: string;
  settings: TimetableSettings;
  /** 시간표(PaidFeature.TIMETABLE)를 쓸 수 있는 계정인지 */
  isTimetableAvailable: boolean;
}

/** 시간표만 만들 때 필요한 값 (가상 등산 장면 시각처럼 일조가 필요 없는 곳) */
export type ScheduleTimetableInput = Pick<
  RouteScheduleInput,
  'legStats' | 'waypointCount' | 'analysisState' | 'departure' | 'settings' | 'isTimetableAvailable'
>;

/** 경로 일정: 시간표(잠김이면 null)와 일조 카드·HUD가 쓸 예상 소요 시간 */
export interface RouteSchedule {
  timetable: Timetable | null;
  /** 일조 카드가 쓸 예상 소요 (초): 시간표가 있으면 그 전체 소요, 없으면 Tobler 이동 시간 */
  durationSeconds: number;
  daylight: DaylightPlan | null;
  /** 늦어도 출발 (시간표가 있을 때만) */
  latestDeparture: LatestDeparture | null;
}

/**
 * 지금 쓸 수 있는 시간표. 잠긴 계정·분석 미완료·경유점 수와 구간 수 불일치·계산 불가면 null
 * (부르는 쪽은 기존 Tobler 시간으로 폴백한다)
 */
export const buildScheduleTimetable = ({
  legStats,
  waypointCount,
  analysisState,
  departure,
  settings,
  isTimetableAvailable,
}: ScheduleTimetableInput): Timetable | null => {
  // 잠긴 계정에는 계산 결과를 노출하지 않는다 (F27-E)
  if (!isTimetableAvailable || analysisState !== LoadState.READY) {
    return null;
  }

  if (legStats.length === 0 || legStats.length + 1 !== waypointCount) {
    return null;
  }

  const timetable = buildTimetable({ legs: legStats, departure, settings });

  return timetable.rows.length > 0 ? timetable : null;
};

/**
 * 경로 탭의 일정 계산 (F27-C·E). 시간표를 쓸 수 있으면 일조 카드도 시간표의 전체 소요 시간을 쓰고,
 * 잠겼거나 계산할 수 없으면 기존처럼 Tobler 이동 시간을 쓴다. 일조는 한 번만 계산해 일몰 역산에도 쓴다
 */
export const computeRouteSchedule = (input: RouteScheduleInput): RouteSchedule => {
  const { mountain, stats, departure } = input;
  const timetable = buildScheduleTimetable(input);
  const durationSeconds = timetable ? timetable.totals.totalSeconds : (stats?.durationSeconds ?? 0);

  if (!mountain || !stats || stats.distance <= 0) {
    return { timetable, durationSeconds, daylight: null, latestDeparture: null };
  }

  // 출발 시각이 잘못됐거나 예상 도착 시각이 날짜 범위를 벗어나면 도메인이 null을 돌려준다
  const daylight = planDaylightSafely({
    summit: mountain.summit,
    departure: new Date(departure),
    durationSeconds,
  });
  const latestDeparture = timetable ? computeLatestDeparture({ daylight, totalSeconds: durationSeconds }) : null;

  return { timetable, durationSeconds, daylight, latestDeparture };
};

/**
 * "늦어도 HH:mm 출발"(출발일과 다른 날이면 "+1일") 또는 하루 안에 마칠 수 없다는 문구. 계산할 수 없으면 null
 */
export const describeLatestDeparture = (latest: LatestDeparture | null, departure: Date): string | null => {
  if (!latest) {
    return null;
  }

  if (!latest.canFinishInDaylight || !latest.latestDeparture) {
    return LATEST_DEPARTURE_IMPOSSIBLE_TEXT;
  }

  return `늦어도 ${formatClockWithDayOffset(new Date(latest.latestDeparture), departure)} 출발`;
};

export interface FlythroughElapsedInput {
  timetable: Timetable | null;
  profile: ProfileSample[];
  /** 표본별 누적 Tobler 시간 (초) */
  times: number[];
  /** 경유점별 누적 거리 (m) */
  waypointDistances: number[];
  /** 경로 위 거리 (m) */
  distance: number;
}

/** distance가 속한 구간 번호 (마지막 경유점 위치는 마지막 구간) */
const findLegIndex = (waypointDistances: number[], distance: number, legCount: number): number => {
  let legIndex = 0;

  for (let index = 1; index < legCount; index += 1) {
    if ((waypointDistances[index] ?? Number.POSITIVE_INFINITY) <= distance) {
      legIndex = index;
    }
  }

  return legIndex;
};

const readElapsedAt = (profile: ProfileSample[], times: number[], distance: number): number =>
  sampleProfileAt(profile, times, distance)?.elapsed ?? 0;

/**
 * 경로 위 distance 지점까지 시간표 기준 경과 (초). 구간 안에서는 Tobler 시간 비율로 나누고,
 * 경유점에서는 머문 뒤 출발한 것으로 본다. 시간표가 없거나 경유점 거리 배열이 시간표와 맞지 않으면 null
 * (부르는 쪽은 기존 Tobler 경과를 쓴다)
 */
export const computeFlythroughElapsed = ({
  timetable,
  profile,
  times,
  waypointDistances,
  distance,
}: FlythroughElapsedInput): number | null => {
  const rowCount = timetable?.rows.length ?? 0;
  const legCount = rowCount - 1;

  if (!timetable || legCount < 1 || waypointDistances.length !== rowCount) {
    return null;
  }

  const legIndex = findLegIndex(waypointDistances, distance, legCount);
  const startDistance = waypointDistances[legIndex] ?? 0;
  const endDistance = waypointDistances[legIndex + 1] ?? startDistance;
  const startElapsed = readElapsedAt(profile, times, startDistance);
  const endElapsed = readElapsedAt(profile, times, endDistance);
  const currentElapsed = readElapsedAt(profile, times, distance);
  let fraction = 0;

  if (endElapsed > startElapsed) {
    fraction = (currentElapsed - startElapsed) / (endElapsed - startElapsed);
  } else if (endDistance > startDistance) {
    fraction = (distance - startDistance) / (endDistance - startDistance);
  }

  return interpolateTimetableElapsed(timetable, legIndex, fraction);
};

/**
 * 경로 위 distance 지점의 예상 경과 (초) — 가상 등산 HUD·장면 시각·프로파일 hover가 함께 쓴다.
 * 시간표가 있으면 시간표 기준, 없으면 Tobler 경과. 프로파일 표본이 없으면 null
 */
export const resolveRouteElapsed = (input: FlythroughElapsedInput): number | null => {
  const sample = sampleProfileAt(input.profile, input.times, input.distance);

  if (!sample) {
    return null;
  }

  return computeFlythroughElapsed({ ...input, distance: sample.distance }) ?? sample.elapsed;
};
