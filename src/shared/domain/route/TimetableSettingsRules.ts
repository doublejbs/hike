import { HikingPace } from '../../model/HikingPace';
import { PackWeight } from '../../model/PackWeight';
import type { TimetableSettings } from '../../model/TimetableSettings';
import { isRecord } from '../../util/TypeGuard';

/** 페이스별 이동 시간 배율 */
export const PACE_MULTIPLIERS: Record<HikingPace, number> = {
  [HikingPace.SLOW]: 1.3,
  [HikingPace.NORMAL]: 1,
  [HikingPace.FAST]: 0.8,
};

/** 짐 무게별 이동 시간 배율 */
export const PACK_MULTIPLIERS: Record<PackWeight, number> = {
  [PackWeight.LIGHT]: 1,
  [PackWeight.MEDIUM]: 1.1,
  [PackWeight.HEAVY]: 1.25,
};

export const DEFAULT_HIKING_PACE = HikingPace.NORMAL;
export const DEFAULT_PACK_WEIGHT = PackWeight.LIGHT;
/** 걷기 60분마다 쉬는 기본 분 */
export const DEFAULT_REST_MINUTES_PER_HOUR = 10;
export const MIN_REST_MINUTES_PER_HOUR = 0;
export const MAX_REST_MINUTES_PER_HOUR = 30;
export const MIN_STAY_MINUTES = 0;
export const MAX_STAY_MINUTES = 600;

const HIKING_PACES = new Set<string>(Object.values(HikingPace));
const PACK_WEIGHTS = new Set<string>(Object.values(PackWeight));

const isIntegerInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const isHikingPace = (value: unknown): value is HikingPace =>
  typeof value === 'string' && HIKING_PACES.has(value);

const isPackWeight = (value: unknown): value is PackWeight =>
  typeof value === 'string' && PACK_WEIGHTS.has(value);

/** 배열 길이로 쓸 수 있는 값 (음수·NaN·무한대는 0, 소수는 내림) */
const toLength = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);

/** 경유점 waypointCount개의 기본 설정 */
export const createDefaultTimetableSettings = (waypointCount: number): TimetableSettings => ({
  pace: DEFAULT_HIKING_PACE,
  pack: DEFAULT_PACK_WEIGHT,
  restMinutesPerHour: DEFAULT_REST_MINUTES_PER_HOUR,
  stayMinutes: Array.from({ length: toLength(waypointCount) }, () => 0),
});

/** 머묾 배열을 length 길이로 맞춘다: 모자란 자리는 0, 남는 자리는 버린다 (새 배열) */
export const resizeStayMinutes = (stayMinutes: readonly number[], length: number): number[] =>
  Array.from({ length: toLength(length) }, (_, index) => stayMinutes[index] ?? 0);

/** 경유점 currentLength개 뒤에 addedCount개가 붙을 때의 머묾 배열 (추가된 자리는 0) */
export const appendStayMinutes = (
  stayMinutes: readonly number[],
  currentLength: number,
  addedCount: number,
): number[] =>
  resizeStayMinutes(resizeStayMinutes(stayMinutes, currentLength), currentLength + Math.max(0, addedCount));

/** 경유점 length개 중 index 자리를 뺀 머묾 배열 */
export const removeStayMinutesAt = (
  stayMinutes: readonly number[],
  length: number,
  index: number,
): number[] => resizeStayMinutes(stayMinutes, length).filter((_, position) => position !== index);

/** 경유점 length개를 뒤집을 때의 머묾 배열 */
export const reverseStayMinutes = (stayMinutes: readonly number[], length: number): number[] =>
  resizeStayMinutes(stayMinutes, length).reverse();

/**
 * 저장된(또는 알 수 없는) 값을 설정으로 읽는다. 없거나 객체가 아니면 기본값,
 * 범위를 벗어난 값·모르는 enum 값은 그 항목의 기본값, 머묾 배열은 경유점 수에 맞춘다 (범위 밖 칸은 0)
 */
export const normalizeTimetableSettings = (value: unknown, waypointCount: number): TimetableSettings => {
  const defaults = createDefaultTimetableSettings(waypointCount);

  if (!isRecord(value)) {
    return defaults;
  }

  const rawStay: unknown[] = Array.isArray(value.stayMinutes) ? value.stayMinutes : [];

  return {
    pace: isHikingPace(value.pace) ? value.pace : defaults.pace,
    pack: isPackWeight(value.pack) ? value.pack : defaults.pack,
    restMinutesPerHour: isIntegerInRange(
      value.restMinutesPerHour,
      MIN_REST_MINUTES_PER_HOUR,
      MAX_REST_MINUTES_PER_HOUR,
    )
      ? value.restMinutesPerHour
      : defaults.restMinutesPerHour,
    stayMinutes: defaults.stayMinutes.map((_, index) => {
      const minutes = rawStay[index];

      return isIntegerInRange(minutes, MIN_STAY_MINUTES, MAX_STAY_MINUTES) ? minutes : 0;
    }),
  };
};
