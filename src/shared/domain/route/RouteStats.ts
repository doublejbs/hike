import type { ProfileSample } from '../../model/ProfileSample';
import type { RouteStats } from '../../model/RouteStats';
import { estimateDuration } from './HikingTime';

/** 누적 상승·하강 계산 시 무시하는 고도 노이즈 임계값 (m) */
export const ELEVATION_NOISE_THRESHOLD_METERS = 3;

/** 고도 프로파일에서 거리·상승·하강·경사·예상 시간을 계산한다 */
export const computeRouteStats = (profile: ProfileSample[]): RouteStats => {
  const first = profile[0];
  const last = profile.at(-1);

  if (!first || !last) {
    return {
      distance: 0,
      ascent: 0,
      descent: 0,
      maxElevation: 0,
      minElevation: 0,
      averageGrade: 0,
      maxGrade: 0,
      durationSeconds: 0,
    };
  }

  let ascent = 0;
  let descent = 0;
  let reference = first.elevation;
  let maxElevation = first.elevation;
  let minElevation = first.elevation;
  let weightedGradeSum = 0;
  let gradedDistance = 0;
  let maxGrade = 0;

  for (let i = 1; i < profile.length; i += 1) {
    const previous = profile[i - 1]!;
    const current = profile[i]!;
    const elevation = current.elevation;

    maxElevation = Math.max(maxElevation, elevation);
    minElevation = Math.min(minElevation, elevation);

    // 히스테리시스: 마지막 기준 고도에서 임계값 이상 벗어났을 때만 누적한다
    if (elevation - reference >= ELEVATION_NOISE_THRESHOLD_METERS) {
      ascent += elevation - reference;
      reference = elevation;
    } else if (reference - elevation >= ELEVATION_NOISE_THRESHOLD_METERS) {
      descent += reference - elevation;
      reference = elevation;
    }

    const segmentDistance = current.distance - previous.distance;

    if (segmentDistance > 0) {
      const grade = (Math.abs(elevation - previous.elevation) / segmentDistance) * 100;

      weightedGradeSum += grade * segmentDistance;
      gradedDistance += segmentDistance;
      maxGrade = Math.max(maxGrade, grade);
    }
  }

  return {
    distance: last.distance - first.distance,
    ascent,
    descent,
    maxElevation,
    minElevation,
    averageGrade: gradedDistance > 0 ? weightedGradeSum / gradedDistance : 0,
    maxGrade,
    durationSeconds: estimateDuration(profile),
  };
};
