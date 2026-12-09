import type { GeoPoint } from '../../model/GeoPoint';
import type { ProfileSample } from '../../model/ProfileSample';
import { computeDistance } from '../geo/GeoMath';

/** 좌표·고도 배열로 누적 거리가 포함된 프로파일을 만든다 */
export const buildProfile = (points: GeoPoint[], elevations: number[]): ProfileSample[] => {
  let distance = 0;

  return points.map((point, index) => {
    const previous = points[index - 1];

    if (previous) {
      distance += computeDistance(previous, point);
    }

    return { point, distance, elevation: elevations[index] ?? 0 };
  });
};
