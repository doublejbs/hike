import type { GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { computeGradeAt } from '@shared/domain/route/Grade';
import { computeToblerSpeed } from '@shared/domain/route/HikingTime';

/** 경로 리샘플 간격 (m). 고도 프로파일 표본 간격과 같다 */
export const SAMPLE_STEP_METERS = 20;

export interface ProfilePoint {
  point: GeoPoint;
  distance: number;
  elevation: number;
  /** 국소 경사 (%) — 오르막 양수 */
  grade: number;
  /** 출발 후 Tobler 예상 경과 시간 (초) */
  elapsed: number;
  index: number;
}

/** 이동 평균으로 DEM 노이즈를 줄인다. 양 끝은 창을 줄여서 처리한다 */
export const smoothElevations = (values: number[], windowSize: number): number[] => {
  const half = Math.floor(windowSize / 2);

  return values.map((_, index) => {
    const start = Math.max(0, index - half);
    const end = Math.min(values.length - 1, index + half);
    let sum = 0;

    for (let i = start; i <= end; i += 1) {
      sum += values[i] ?? 0;
    }

    return sum / (end - start + 1);
  });
};

/** 표본별 누적 Tobler 시간(초). HikingTime.estimateDuration과 같은 방식으로 구간 적분한다 */
export const computeCumulativeTimes = (profile: ProfileSample[]): number[] => {
  const times: number[] = [];
  let elapsed = 0;

  profile.forEach((sample, index) => {
    const previous = profile[index - 1];

    if (previous) {
      const run = sample.distance - previous.distance;

      if (run > 0) {
        const slope = (sample.elevation - previous.elevation) / run;
        const speedMetersPerSecond = (computeToblerSpeed(slope) * 1000) / 3600;

        elapsed += run / speedMetersPerSecond;
      }
    }

    times.push(elapsed);
  });

  return times;
};

/** distance 이하인 마지막 표본 인덱스 (이진 탐색) */
export const findSampleIndex = (profile: ProfileSample[], distance: number): number => {
  let low = 0;
  let high = profile.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if ((profile[middle]?.distance ?? 0) <= distance) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return Math.max(0, low);
};

/** 프로파일 위 임의 거리의 위치·고도·경사·경과 시간을 보간한다 */
export const sampleProfileAt = (profile: ProfileSample[], times: number[], distance: number): ProfilePoint | null => {
  const first = profile[0];
  const last = profile.at(-1);

  if (!first || !last) {
    return null;
  }

  const clamped = Math.max(0, Math.min(last.distance, distance));
  const index = findSampleIndex(profile, clamped);
  const start = profile[index] ?? first;
  const end = profile[index + 1] ?? start;
  const span = end.distance - start.distance;
  const t = span > 0 ? (clamped - start.distance) / span : 0;
  const startTime = times[index] ?? 0;
  const endTime = times[index + 1] ?? startTime;

  return {
    point: {
      lng: start.point.lng + (end.point.lng - start.point.lng) * t,
      lat: start.point.lat + (end.point.lat - start.point.lat) * t,
    },
    distance: clamped,
    elevation: start.elevation + (end.elevation - start.elevation) * t,
    grade: computeGradeAt(profile, index),
    elapsed: startTime + (endTime - startTime) * t,
    index,
  };
};

/** [from, to] 거리 구간을 잘라 거리 0부터 다시 시작하는 프로파일로 만든다 */
export const sliceProfile = (profile: ProfileSample[], from: number, to: number): ProfileSample[] => {
  const slice = profile.filter((sample) => sample.distance >= from - 0.01 && sample.distance <= to + 0.01);

  return slice.map((sample) => ({ ...sample, distance: sample.distance - from }));
};
