import { computeDistance, interpolatePoint, projectOntoSegment } from '../geo/GeoMath';
import { estimateDuration } from '../route/HikingTime';
import { ELEVATION_NOISE_THRESHOLD_METERS } from '../route/RouteStats';
import type { ElevatedPoint, GeoPoint } from '../../model/GeoPoint';
import type { ProfileSample } from '../../model/ProfileSample';
import type { RouteProgress } from '../../model/RouteProgress';
import { clamp } from '../../util/MathUtil';

/** 직전 진행 거리에서 뒤로 우선해 살피는 범위 (m) */
export const PROGRESS_LOOKBEHIND_METERS = 200;

/** 직전 진행 거리에서 앞으로 우선해 살피는 범위 (m) */
export const PROGRESS_LOOKAHEAD_METERS = 1_000;

/** 우선 범위 밖 구간이 이만큼 이상 더 가까울 때만 범위 밖을 택한다 (m) */
export const PROGRESS_JUMP_TOLERANCE_METERS = 30;

const MIN_PATH_POINTS = 2;
const MS_PER_SECOND = 1000;

/**
 * 진행률 계산용으로 미리 계산해 둔 경로 데이터. 꼭짓점별 누적 값(거리·상승·하강·예상 시간)을 담아
 * 매 위치마다 프로파일을 다시 만들지 않고 "전체 − 진행 지점까지 누적"으로 남은 값을 구한다
 */
export interface RouteProgressIndex {
  /** 좌표·고도가 유효한 꼭짓점 */
  points: GeoPoint[];
  /** 출발점부터의 누적 수평 거리 프로파일 (buildProfile과 같은 방식) */
  profile: ProfileSample[];
  /** 꼭짓점까지 누적 상승 (m, computeRouteStats와 같은 3 m 히스테리시스) */
  cumulativeAscent: number[];
  /** 꼭짓점까지 누적 하강 (m) */
  cumulativeDescent: number[];
  /** 꼭짓점까지 누적 예상 시간 (초, estimateDuration과 같은 방식) */
  cumulativeSeconds: number[];
  totalDistance: number;
}

interface PathProjection {
  /** 구간 시작 꼭짓점 인덱스 */
  segmentIndex: number;
  /** 구간 위 비율 (0–1) */
  t: number;
  distanceToRoute: number;
}

const isValidPoint = (point: ElevatedPoint): boolean =>
  Number.isFinite(point.lng) && Number.isFinite(point.lat) && Number.isFinite(point.elevation);

const buildPathProfile = (path: ElevatedPoint[]): ProfileSample[] => {
  let distance = 0;

  return path.map((point, index) => {
    const previous = path[index - 1];

    if (previous) {
      distance += computeDistance(previous, point);
    }

    return { point: { lng: point.lng, lat: point.lat }, distance, elevation: point.elevation };
  });
};

/** computeRouteStats와 같은 히스테리시스로 꼭짓점별 누적 상승·하강을 구한다 */
const computeCumulativeClimb = (profile: ProfileSample[]): { ascent: number[]; descent: number[] } => {
  const ascent: number[] = [];
  const descent: number[] = [];
  let reference = profile[0]?.elevation ?? 0;
  let ascentSum = 0;
  let descentSum = 0;

  for (const { elevation } of profile) {
    if (elevation - reference >= ELEVATION_NOISE_THRESHOLD_METERS) {
      ascentSum += elevation - reference;
      reference = elevation;
    } else if (reference - elevation >= ELEVATION_NOISE_THRESHOLD_METERS) {
      descentSum += reference - elevation;
      reference = elevation;
    }

    ascent.push(ascentSum);
    descent.push(descentSum);
  }

  return { ascent, descent };
};

const computeCumulativeSeconds = (profile: ProfileSample[]): number[] => {
  const seconds: number[] = [];
  let elapsed = 0;

  profile.forEach((sample, index) => {
    const previous = profile[index - 1];

    if (previous) {
      elapsed += estimateDuration([previous, sample]);
    }

    seconds.push(elapsed);
  });

  return seconds;
};

/** 계획 경로로 진행률 색인을 만든다. 좌표·고도가 유효한 점이 2개 미만이면 null */
export const createRouteProgressIndex = (path: ElevatedPoint[]): RouteProgressIndex | null => {
  const validPath = path.filter(isValidPoint);

  if (validPath.length < MIN_PATH_POINTS) {
    return null;
  }

  const profile = buildPathProfile(validPath);
  const { ascent, descent } = computeCumulativeClimb(profile);

  return {
    points: profile.map((sample) => sample.point),
    profile,
    cumulativeAscent: ascent,
    cumulativeDescent: descent,
    cumulativeSeconds: computeCumulativeSeconds(profile),
    totalDistance: profile.at(-1)?.distance ?? 0,
  };
};

/** 구간 위 비율 t의 누적 값 (t = 0·1에서 양 끝 값과 정확히 같다) */
const interpolateCumulative = (values: number[], segmentIndex: number, t: number): number => {
  const start = values[segmentIndex] ?? 0;
  const end = values[segmentIndex + 1] ?? start;

  return (1 - t) * start + t * end;
};

const getDistanceAt = (index: RouteProgressIndex, segmentIndex: number): number =>
  index.profile[segmentIndex]?.distance ?? 0;

/** 구간 위 비율 t의 경로 고도 (고도가 없는 꼭짓점은 색인에서 이미 걸러졌다) */
const getElevationAt = (index: RouteProgressIndex, segmentIndex: number, t: number): number => {
  const start = index.profile[segmentIndex]?.elevation ?? 0;
  const end = index.profile[segmentIndex + 1]?.elevation ?? start;

  return (1 - t) * start + t * end;
};

interface DistanceWindow {
  from: number;
  to: number;
}

/** 구간 i의 [from, to] 거리 범위에 해당하는 t 범위. 겹치지 않으면 null */
const getWindowRange = (
  index: RouteProgressIndex,
  segmentIndex: number,
  window: DistanceWindow,
): { min: number; max: number } | null => {
  const start = getDistanceAt(index, segmentIndex);
  const end = getDistanceAt(index, segmentIndex + 1);

  if (end < window.from || start > window.to) {
    return null;
  }

  const length = end - start;

  if (length <= 0) {
    return { min: 0, max: 0 };
  }

  return { min: clamp((window.from - start) / length, 0, 1), max: clamp((window.to - start) / length, 0, 1) };
};

const isCloser = (candidate: PathProjection, best: PathProjection | null): boolean =>
  best === null || candidate.distanceToRoute < best.distanceToRoute;

/** 경로 전체와 우선 범위 안에서 각각 가장 가까운 투영을 찾는다 */
const findProjections = (
  index: RouteProgressIndex,
  point: GeoPoint,
  window: DistanceWindow | null,
): { global: PathProjection; windowed: PathProjection | null } => {
  let global: PathProjection | null = null;
  let windowed: PathProjection | null = null;

  for (let i = 0; i < index.points.length - 1; i += 1) {
    const a = index.points[i]!;
    const b = index.points[i + 1]!;
    const projection = projectOntoSegment(point, a, b);
    const candidate: PathProjection = {
      segmentIndex: i,
      t: projection.t,
      distanceToRoute: computeDistance(point, projection.foot),
    };

    if (isCloser(candidate, global)) {
      global = candidate;
    }

    const range = window ? getWindowRange(index, i, window) : null;

    if (range) {
      const t = clamp(projection.t, range.min, range.max);
      const windowCandidate =
        t === projection.t
          ? candidate
          : { segmentIndex: i, t, distanceToRoute: computeDistance(point, interpolatePoint(a, b, t)) };

      if (isCloser(windowCandidate, windowed)) {
        windowed = windowCandidate;
      }
    }
  }

  return { global: global ?? { segmentIndex: 0, t: 0, distanceToRoute: Number.NaN }, windowed };
};

const createWindow = (index: RouteProgressIndex, previousDistanceAlong: number | null): DistanceWindow | null => {
  if (previousDistanceAlong === null || !Number.isFinite(previousDistanceAlong)) {
    return null;
  }

  const anchor = clamp(previousDistanceAlong, 0, index.totalDistance);

  return {
    from: Math.max(0, anchor - PROGRESS_LOOKBEHIND_METERS),
    to: Math.min(index.totalDistance, anchor + PROGRESS_LOOKAHEAD_METERS),
  };
};

/** 직전 진행 근처(−200 m ~ +1,000 m)를 우선하고, 범위 밖이 30 m 이상 더 가까울 때만 범위 밖을 택한다 */
const selectProjection = (
  index: RouteProgressIndex,
  point: GeoPoint,
  previousDistanceAlong: number | null,
): PathProjection => {
  const { global, windowed } = findProjections(index, point, createWindow(index, previousDistanceAlong));

  if (windowed && windowed.distanceToRoute - global.distanceToRoute < PROGRESS_JUMP_TOLERANCE_METERS) {
    return windowed;
  }

  return global;
};

/**
 * 위치를 계획 경로에 투영해 진행 거리·경로까지 거리·남은 거리·남은 상승/하강·남은 시간·도착 예상 시각·경로 고도를 구한다.
 * 남은 값은 진행 지점(구간 안 부분 포함) 이후의 프로파일 기준이다
 */
export const computeRouteProgress = (
  index: RouteProgressIndex,
  point: GeoPoint,
  previousDistanceAlong: number | null,
  nowMs: number,
): RouteProgress => {
  const { segmentIndex, t, distanceToRoute } = selectProjection(index, point, previousDistanceAlong);
  const distanceAlong = (1 - t) * getDistanceAt(index, segmentIndex) + t * getDistanceAt(index, segmentIndex + 1);
  const totalAscent = index.cumulativeAscent.at(-1) ?? 0;
  const totalDescent = index.cumulativeDescent.at(-1) ?? 0;
  const totalSeconds = index.cumulativeSeconds.at(-1) ?? 0;
  const remainingDurationSeconds = Math.max(
    0,
    totalSeconds - interpolateCumulative(index.cumulativeSeconds, segmentIndex, t),
  );

  return {
    distanceAlong,
    distanceToRoute,
    fraction: index.totalDistance > 0 ? clamp(distanceAlong / index.totalDistance, 0, 1) : 1,
    remainingDistance: Math.max(0, index.totalDistance - distanceAlong),
    remainingAscent: Math.max(0, totalAscent - interpolateCumulative(index.cumulativeAscent, segmentIndex, t)),
    remainingDescent: Math.max(0, totalDescent - interpolateCumulative(index.cumulativeDescent, segmentIndex, t)),
    remainingDurationSeconds,
    arrivalMs: nowMs + remainingDurationSeconds * MS_PER_SECOND,
    elevation: getElevationAt(index, segmentIndex, t),
  };
};
