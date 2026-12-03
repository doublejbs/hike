import type { ProfileSample } from '@shared/model/ProfileSample';
import { HASH_SEED, combineHash32, finalizeHash32 } from '@shared/util/MathUtil';

/** 좌표 → 정수 배율 (1e-6° ≈ 0.1 m) */
const COORDINATE_SCALE = 1e6;
/** 두 번째 해시 줄의 초기값 (첫 줄과 독립) */
const SECOND_HASH_SEED = 0x2545f491;
const HEX_RADIX = 16;
/** 32비트 해시 한 줄의 16진수 자릿수. 두 줄을 이어 붙일 때 경계가 모호하지 않게 고정 폭으로 채운다 */
const HASH_HEX_WIDTH = 8;

const formatHash = (hash: number): string => hash.toString(HEX_RADIX).padStart(HASH_HEX_WIDTH, '0');

/**
 * 프로파일 좌표 내용 키 = 점 개수 + 좌표 해시 두 줄(64비트, 각 8자리 16진수).
 * 내용이 같은 새 배열(경로를 다시 분석한 결과)이면 같은 키라 나무·건물을 다시 만들지 않는다. 고도·거리는 보지 않는다.
 */
export const computeProfileKey = (profile: ProfileSample[]): string => {
  let first = HASH_SEED;
  let second = SECOND_HASH_SEED;

  for (const { point } of profile) {
    const lng = Math.round(point.lng * COORDINATE_SCALE);
    const lat = Math.round(point.lat * COORDINATE_SCALE);

    first = combineHash32(combineHash32(first, lng), lat);
    second = combineHash32(combineHash32(second, lat), lng);
  }

  return `${profile.length}:${formatHash(finalizeHash32(first))}${formatHash(finalizeHash32(second))}`;
};
