import { GradeBand } from '../../model/GradeBand';
import type { ProfileSample } from '../../model/ProfileSample';
import type {
  SlopeBandDistance,
  SlopeDistribution,
  SteepSection,
  SteepSectionSummary,
} from '../../model/SlopeAnalysis';
import { SlopeDirection } from '../../model/SlopeDirection';
import { classifyGrade, computeSegmentGrades } from './Grade';

/** 같은 방향 급경사 묶음 사이 틈이 이 길이 이하면 하나로 합친다 (m) — DEM 노이즈로 빠진 조각을 메운다 */
export const STEEP_GAP_MERGE_METERS = 40;
/** 합친 뒤 이보다 짧은 급경사 구간은 버린다 (m) */
export const STEEP_MIN_LENGTH_METERS = 40;

/** 분포의 구간 순서 (완만 → 급경사) */
const BAND_ORDER: GradeBand[] = [GradeBand.GENTLE, GradeBand.MODERATE, GradeBand.STEEP, GradeBand.SEVERE];

const MIN_SAMPLES = 2;

const toDirection = (grade: number): SlopeDirection => (grade >= 0 ? SlopeDirection.UP : SlopeDirection.DOWN);

/**
 * 경사 구간별 거리 분포 (F29-A): 조각 i(표본 i → i+1)의 길이를 그 조각의 구간·방향에 더한다.
 * 경사는 고도 프로파일 차트와 같은 computeSegmentGrades(앞뒤 2표본 창), 구간은 classifyGrade.
 * 길이 0 조각은 건너뛴다. 표본이 2개 미만이거나 전체 거리가 0이면 null
 */
export const computeSlopeDistribution = (profile: ProfileSample[]): SlopeDistribution | null => {
  if (profile.length < MIN_SAMPLES) {
    return null;
  }

  const sums = new Map<GradeBand, { up: number; down: number }>(
    BAND_ORDER.map((band) => [band, { up: 0, down: 0 }]),
  );
  let totalDistance = 0;

  computeSegmentGrades(profile).forEach((grade, i) => {
    const length = profile[i + 1]!.distance - profile[i]!.distance;

    if (length <= 0) {
      return;
    }

    const sum = sums.get(classifyGrade(grade))!;

    if (toDirection(grade) === SlopeDirection.UP) {
      sum.up += length;
    } else {
      sum.down += length;
    }

    totalDistance += length;
  });

  if (totalDistance <= 0) {
    return null;
  }

  const bands = BAND_ORDER.map((band): SlopeBandDistance => {
    const { up, down } = sums.get(band)!;

    return {
      band,
      upDistance: up,
      downDistance: down,
      distance: up + down,
      share: (up + down) / totalDistance,
    };
  });

  return { totalDistance, bands };
};

/** 급경사 조각 묶음: 표본 인덱스 [start, end] */
interface SteepRun {
  start: number;
  end: number;
  direction: SlopeDirection;
}

/** 같은 방향으로 이어진 급경사 조각 묶음을 경로 순서로 모은다 */
const collectSteepRuns = (grades: readonly number[]): SteepRun[] => {
  const runs: SteepRun[] = [];
  let current: SteepRun | null = null;

  grades.forEach((grade, i) => {
    if (classifyGrade(grade) !== GradeBand.SEVERE) {
      current = null;

      return;
    }

    const direction = toDirection(grade);

    if (current && current.direction === direction) {
      current.end = i + 1;
    } else {
      current = { start: i, end: i + 1, direction };
      runs.push(current);
    }
  });

  return runs;
};

/**
 * 바로 이웃한 같은 방향 묶음 사이 틈이 STEEP_GAP_MERGE_METERS 이하면 틈을 포함해 합친다 (다른 방향 묶음이 사이에 있으면 합치지 않는다).
 * 최소 길이로 버리기 전에 합치므로 짧은 묶음끼리 합쳐 남을 수 있다
 */
const mergeSteepRuns = (profile: ProfileSample[], runs: SteepRun[]): SteepRun[] => {
  const merged: SteepRun[] = [];

  for (const run of runs) {
    const previous = merged.at(-1);

    if (
      previous &&
      previous.direction === run.direction &&
      profile[run.start]!.distance - profile[previous.end]!.distance <= STEEP_GAP_MERGE_METERS
    ) {
      previous.end = run.end;
    } else {
      merged.push({ ...run });
    }
  }

  return merged;
};

/**
 * 구간 값. averageGrade는 구간 순경사(끝 고도 − 시작 고도 ÷ 길이)이고,
 * maxGrade는 차트와 같은 창 경사(computeSegmentGrades)의 최댓값이다 — 둘은 정의가 달라 maxGrade가 더 작을 수도 있다
 */
const toSteepSection = (profile: ProfileSample[], grades: readonly number[], run: SteepRun): SteepSection => {
  const start = profile[run.start]!;
  const end = profile[run.end]!;
  const length = end.distance - start.distance;
  const elevationChange = end.elevation - start.elevation;
  const maxGrade = Math.max(0, ...grades.slice(run.start, run.end).map((grade) => Math.abs(grade)));

  return {
    key: run.start,
    startDistance: start.distance,
    endDistance: end.distance,
    length,
    direction: run.direction,
    elevationChange,
    averageGrade: length > 0 ? (elevationChange / length) * 100 : 0,
    maxGrade,
    path: profile.slice(run.start, run.end + 1).map((sample) => sample.point),
  };
};

/**
 * 급경사 구간 (F29-B): 급경사(|경사| ≥ 25%) 조각이 같은 방향으로 이어진 묶음.
 * 같은 방향 묶음 사이 틈이 40 m 이하면 합치고, 합친 뒤 40 m 미만은 버린다. 경로 순서로 돌려준다
 */
export const findSteepSections = (profile: ProfileSample[]): SteepSection[] => {
  const grades = computeSegmentGrades(profile);

  return mergeSteepRuns(profile, collectSteepRuns(grades))
    .map((run) => toSteepSection(profile, grades, run))
    .filter((section) => section.length >= STEEP_MIN_LENGTH_METERS);
};

const sumLength = (sections: readonly SteepSection[], direction: SlopeDirection): number =>
  sections
    .filter((section) => section.direction === direction)
    .reduce((sum, section) => sum + section.length, 0);

/** 급경사 구간 요약: 개수, 오르막·내리막 합계 길이 */
export const summarizeSteepSections = (sections: readonly SteepSection[]): SteepSectionSummary => ({
  count: sections.length,
  upLength: sumLength(sections, SlopeDirection.UP),
  downLength: sumLength(sections, SlopeDirection.DOWN),
});
