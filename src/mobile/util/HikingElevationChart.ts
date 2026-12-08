import { clamp } from '@shared/util/MathUtil';

/** 그래프 위·아래 여백 (px) — 최고·최저 지점의 선과 현재 위치 점이 잘리지 않게 */
export const ELEVATION_CHART_PADDING_Y = 4;

const MIN_SAMPLES = 2;
/** 간추릴 때 픽셀 열마다 남기는 점 수 (최저·최고) */
const SAMPLES_PER_COLUMN = 2;

/** 고도 그래프 입력 표본 (ProfileSample과 같은 모양) */
export interface ElevationChartSample {
  /** 출발점부터의 누적 수평 거리 (m) */
  distance: number;
  /** 고도 (m) */
  elevation: number;
}

export interface ElevationChartInput {
  /** 경로 전체의 거리–고도 프로파일 (거리 오름차순) */
  profile: ElevationChartSample[];
  /** 현재 진행 거리 (m) — [0, 전체]로 맞춘다. 위치 전이면 null (경로 전체를 남은 영역으로, 진행 표시 없음) */
  distanceAlong: number | null;
  /** 그래프 폭 (px) */
  width: number;
  /** 그래프 높이 (px) */
  height: number;
}

export interface ElevationChartGeometry {
  /** 지나온 영역(출발 ~ 진행 지점) SVG 경로. 진행 0이면 빈 문자열 */
  passedAreaPath: string;
  /** 남은 영역(진행 지점 ~ 도착) SVG 경로. 끝이면 빈 문자열 */
  remainingAreaPath: string;
  /** 진행 거리가 있으면 true — 현재 진행 지점에 세로선과 점을 그린다 */
  hasProgress: boolean;
  /** 현재 진행 지점 x (px). 진행 거리가 없으면 출발점 */
  currentX: number;
  /** 현재 진행 지점의 경로 고도 y (px) */
  currentY: number;
  /** 현재 진행 지점의 경로 고도 (m, 보간) */
  currentElevation: number;
  minElevation: number;
  maxElevation: number;
}

type ChartPoint = [x: number, y: number];

/** 진행 거리 d의 경로 고도 (양 끝 표본 사이 선형 보간) */
const interpolateElevation = (profile: ElevationChartSample[], distance: number): number => {
  let low = 0;
  let high = profile.length - 2;

  // distance 이하인 마지막 구간 시작 표본을 이분 탐색으로 찾는다
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);

    if (profile[mid]!.distance <= distance) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const start = profile[low]!;
  const end = profile[low + 1]!;
  const length = end.distance - start.distance;

  if (length <= 0) {
    return start.elevation;
  }

  const t = clamp((distance - start.distance) / length, 0, 1);

  return (1 - t) * start.elevation + t * end.elevation;
};

/** 표본이 폭 픽셀 수보다 훨씬 많으면 열마다 최저·최고 표본만 남긴다 (봉우리·골짜기 유지, 처음·끝은 항상 남김) */
const downsampleProfile = (
  profile: ElevationChartSample[],
  width: number,
  startDistance: number,
  totalDistance: number,
): ElevationChartSample[] => {
  const columns = Math.max(1, Math.round(width));

  if (profile.length <= columns * SAMPLES_PER_COLUMN) {
    return profile;
  }

  const kept = new Set<number>([0, profile.length - 1]);
  let column = -1;
  let minIndex = 0;
  let maxIndex = 0;

  const flushColumn = () => {
    if (column >= 0) {
      kept.add(minIndex);
      kept.add(maxIndex);
    }
  };

  profile.forEach((sample, index) => {
    const sampleColumn = Math.min(
      columns - 1,
      Math.floor(((sample.distance - startDistance) / totalDistance) * columns),
    );

    if (sampleColumn !== column) {
      flushColumn();
      column = sampleColumn;
      minIndex = index;
      maxIndex = index;

      return;
    }

    if (sample.elevation < profile[minIndex]!.elevation) {
      minIndex = index;
    }

    if (sample.elevation > profile[maxIndex]!.elevation) {
      maxIndex = index;
    }
  });

  flushColumn();

  return [...kept].sort((a, b) => a - b).map((index) => profile[index]!);
};

const formatCoordinate = (value: number): string => String(Math.round(value * 10) / 10);

/** 윗선 점들을 바닥(height)까지 닫은 영역 경로. 점이 2개 미만이면 빈 문자열 */
const toAreaPath = (points: ChartPoint[], height: number): string => {
  const first = points[0];
  const last = points.at(-1);

  if (points.length < MIN_SAMPLES || first === undefined || last === undefined) {
    return '';
  }

  const baseline = formatCoordinate(height);
  const line = points.map(([x, y]) => `L ${formatCoordinate(x)} ${formatCoordinate(y)}`).join(' ');

  return `M ${formatCoordinate(first[0])} ${baseline} ${line} L ${formatCoordinate(last[0])} ${baseline} Z`;
};

/**
 * 산행 고도 그래프 (docs/MobileSpec.md 12.9): 경로 프로파일을 지나온 영역·남은 영역으로 나눈 SVG 경로와
 * 현재 위치(x·y), 최소·최고 고도를 구한다. 고도 범위가 0이면 가운데 선, 표본이 많으면 폭 픽셀 수 정도로 간추린다.
 * 분할 지점은 간추리기 전 프로파일에서 보간한 정확한 위치다. 진행 거리가 없으면(위치 전) 출발점에서 나눠
 * 경로 전체가 남은 영역이 되고 hasProgress가 false다. 그릴 수 없으면(2점 미만·전체 거리 0·크기 0) null
 */
export const computeElevationChart = ({
  profile,
  distanceAlong,
  width,
  height,
}: ElevationChartInput): ElevationChartGeometry | null => {
  const first = profile[0];
  const last = profile.at(-1);

  if (profile.length < MIN_SAMPLES || first === undefined || last === undefined || width <= 0 || height <= 0) {
    return null;
  }

  const startDistance = first.distance;
  const totalDistance = last.distance - startDistance;

  if (!(totalDistance > 0)) {
    return null;
  }

  let minElevation = Number.POSITIVE_INFINITY;
  let maxElevation = Number.NEGATIVE_INFINITY;

  for (const { elevation } of profile) {
    minElevation = Math.min(minElevation, elevation);
    maxElevation = Math.max(maxElevation, elevation);
  }

  const range = maxElevation - minElevation;
  const plotHeight = height - 2 * ELEVATION_CHART_PADDING_Y;

  const toX = (distance: number): number => ((distance - startDistance) / totalDistance) * width;

  const toY = (elevation: number): number => {
    if (range <= 0) {
      return height / 2;
    }

    return ELEVATION_CHART_PADDING_Y + (1 - (elevation - minElevation) / range) * plotHeight;
  };

  const hasProgress = distanceAlong !== null;
  const splitDistance =
    distanceAlong !== null && Number.isFinite(distanceAlong)
      ? clamp(distanceAlong, startDistance, last.distance)
      : startDistance;
  const currentElevation = interpolateElevation(profile, splitDistance);
  const splitPoint: ChartPoint = [toX(splitDistance), toY(currentElevation)];
  const samples = downsampleProfile(profile, width, startDistance, totalDistance);
  const toPoint = (sample: ElevationChartSample): ChartPoint => [toX(sample.distance), toY(sample.elevation)];
  const passedPoints = [...samples.filter((sample) => sample.distance < splitDistance).map(toPoint), splitPoint];
  const remainingPoints = [splitPoint, ...samples.filter((sample) => sample.distance > splitDistance).map(toPoint)];

  return {
    passedAreaPath: splitDistance > startDistance ? toAreaPath(passedPoints, height) : '',
    remainingAreaPath: splitDistance < last.distance ? toAreaPath(remainingPoints, height) : '',
    hasProgress,
    currentX: splitPoint[0],
    currentY: splitPoint[1],
    currentElevation,
    minElevation,
    maxElevation,
  };
};
