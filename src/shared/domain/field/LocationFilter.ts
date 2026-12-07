import { computeDistance } from '../geo/GeoMath';
import type { LocationFix } from '../../model/LocationFix';

/** 진행률·이탈 판정에 쓰는 위치의 최대 수평 정확도 반경 (m) */
export const MAX_FIX_ACCURACY_METERS = 50;

/** 직전 채택 점 대비 허용하는 최대 이동 속도 (m/s, 36 km/h) */
export const MAX_FIX_SPEED_MPS = 10;

/** 채택 점이 튄 점일 때 기준점을 다시 잡는 데 필요한 서로 맞는 연속 거절 점 수 */
export const ANCHOR_RESET_CONSECUTIVE_FIXES = 3;

/** 기준점 다시 잡기 후보끼리 허용하는 최대 시각 간격 (ms). 넘으면 새 점부터 다시 센다 */
export const ANCHOR_RESET_MAX_GAP_MS = 30_000;

const MS_PER_SECOND = 1000;

const hasUsableAccuracy = (fix: LocationFix): boolean =>
  Number.isFinite(fix.accuracy) && fix.accuracy >= 0 && fix.accuracy <= MAX_FIX_ACCURACY_METERS;

const hasFiniteCoordinates = (fix: LocationFix): boolean =>
  Number.isFinite(fix.lng) && Number.isFinite(fix.lat) && Number.isFinite(fix.timestampMs);

/** 좌표·시각이 숫자이고 정확도가 50 m 이하인지 (직전 점과 비교하기 전 단계) */
export const isUsableFix = (fix: LocationFix): boolean => hasFiniteCoordinates(fix) && hasUsableAccuracy(fix);

/** previous → next 이동이 그럴듯한지: 시각이 뒤로 가고, 속도가 초속 10 m 이하 */
const isPlausibleMove = (previous: LocationFix, next: LocationFix): boolean => {
  const elapsedSeconds = (next.timestampMs - previous.timestampMs) / MS_PER_SECOND;

  if (!(elapsedSeconds > 0)) {
    return false;
  }

  const speed = computeDistance(previous, next) / elapsedSeconds;

  return speed <= MAX_FIX_SPEED_MPS;
};

/**
 * 위치 측정값을 진행률·이탈 판정에 쓸지 정한다.
 * 정확도가 50 m를 넘거나, 직전 채택 점보다 시각이 같거나 이르거나, 직전 채택 점 대비 초속 10 m를 넘으면 버린다.
 * 첫 점(previous = null)은 정확도만 본다
 */
export const acceptLocationFix = (previous: LocationFix | null, next: LocationFix): boolean => {
  if (!isUsableFix(next)) {
    return false;
  }

  if (!previous) {
    return true;
  }

  return isPlausibleMove(previous, next);
};

/**
 * 기준점 다시 잡기 후보들이 서로 맞는지: 이웃한 두 점마다 시각이 늘고, 간격이 30초(ANCHOR_RESET_MAX_GAP_MS) 이하이고,
 * 속도가 초속 10 m 이하.
 * 점이 2개 미만이면 비교할 것이 없으므로 true
 */
export const areFixesConsistent = (fixes: LocationFix[]): boolean => {
  for (let index = 1; index < fixes.length; index += 1) {
    const previous = fixes[index - 1];
    const next = fixes[index];

    if (!previous || !next || next.timestampMs - previous.timestampMs > ANCHOR_RESET_MAX_GAP_MS) {
      return false;
    }

    if (!isPlausibleMove(previous, next)) {
      return false;
    }
  }

  return true;
};

/**
 * 기준점 다시 잡기 (docs/MobileSpec.md 12.2): 채택 점이 튄 점이면 뒤따르는 정상 점이 모두 속도로 버려진다.
 * 정확도를 통과했지만 버려진 점이 연속 3개(ANCHOR_RESET_CONSECUTIVE_FIXES) 서로 맞으면 마지막 점을 새 기준으로 삼는다
 */
export const shouldResetAnchor = (rejectedFixes: LocationFix[]): boolean => {
  if (rejectedFixes.length < ANCHOR_RESET_CONSECUTIVE_FIXES) {
    return false;
  }

  return areFixesConsistent(rejectedFixes.slice(-ANCHOR_RESET_CONSECUTIVE_FIXES));
};
