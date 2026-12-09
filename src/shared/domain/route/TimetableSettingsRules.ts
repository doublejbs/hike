import { HikingPace } from '../../model/HikingPace';
import { PackWeight } from '../../model/PackWeight';
import type { TimetableSettings } from '../../model/TimetableSettings';
import type { TimetableWaypointSlots } from '../../model/TimetableWaypointSlots';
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
/** 숙박 지점의 기본 다음 날 출발 시각 (F30) */
export const DEFAULT_OVERNIGHT_DEPARTURE = '07:00';

/** "HH:mm" (24시간, 두 자리) — 시 0–23, 분 0–59 */
const OVERNIGHT_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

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

/** 숙박 다음 날 출발 시각으로 쓸 수 있는 "HH:mm" 값인지 (F30) */
export const isOvernightTime = (value: unknown): value is string =>
  typeof value === 'string' && OVERNIGHT_TIME_PATTERN.test(value);

/** "HH:mm"을 시·분으로 읽는다. 형식이 맞지 않으면 null (F30) */
export const parseOvernightTime = (value: unknown): { hours: number; minutes: number } | null => {
  if (!isOvernightTime(value)) {
    return null;
  }

  const [hours, minutes] = value.split(':').map(Number);

  return { hours: hours ?? 0, minutes: minutes ?? 0 };
};

/** 경유점 waypointCount개의 기본 설정 */
export const createDefaultTimetableSettings = (waypointCount: number): TimetableSettings => ({
  pace: DEFAULT_HIKING_PACE,
  pack: DEFAULT_PACK_WEIGHT,
  restMinutesPerHour: DEFAULT_REST_MINUTES_PER_HOUR,
  stayMinutes: Array.from({ length: toLength(waypointCount) }, () => 0),
  overnights: Array.from({ length: toLength(waypointCount) }, () => null),
});

/** 경유점 자리 배열을 length 길이로 맞춘다: 모자란 자리는 fill, 남는 자리는 버린다 (새 배열) */
const resizeSlotValues = <T>(values: readonly T[], length: number, fill: T): T[] =>
  Array.from({ length: toLength(length) }, (_, index) => values[index] ?? fill);

/** 경유점 currentLength개 뒤에 addedCount개가 붙을 때의 자리 배열 (추가된 자리는 fill) */
const appendSlotValues = <T>(values: readonly T[], currentLength: number, addedCount: number, fill: T): T[] =>
  resizeSlotValues(
    resizeSlotValues(values, currentLength, fill),
    currentLength + Math.max(0, addedCount),
    fill,
  );

/** 경유점 length개 중 index 자리를 뺀 자리 배열 */
const removeSlotValueAt = <T>(values: readonly T[], length: number, index: number, fill: T): T[] =>
  resizeSlotValues(values, length, fill).filter((_, position) => position !== index);

/** 경유점 length개를 뒤집을 때의 자리 배열 */
const reverseSlotValues = <T>(values: readonly T[], length: number, fill: T): T[] =>
  resizeSlotValues(values, length, fill).reverse();

/** 머묾 배열을 length 길이로 맞춘다: 모자란 자리는 0, 남는 자리는 버린다 (새 배열) */
export const resizeStayMinutes = (stayMinutes: readonly number[], length: number): number[] =>
  resizeSlotValues(stayMinutes, length, 0);

/** 경유점 currentLength개 뒤에 addedCount개가 붙을 때의 머묾 배열 (추가된 자리는 0) */
export const appendStayMinutes = (
  stayMinutes: readonly number[],
  currentLength: number,
  addedCount: number,
): number[] => appendSlotValues(stayMinutes, currentLength, addedCount, 0);

/** 경유점 length개 중 index 자리를 뺀 머묾 배열 */
export const removeStayMinutesAt = (
  stayMinutes: readonly number[],
  length: number,
  index: number,
): number[] => removeSlotValueAt(stayMinutes, length, index, 0);

/** 경유점 length개를 뒤집을 때의 머묾 배열 */
export const reverseStayMinutes = (stayMinutes: readonly number[], length: number): number[] =>
  reverseSlotValues(stayMinutes, length, 0);

/** 숙박 배열을 length 길이로 맞춘다: 모자란 자리는 null, 남는 자리는 버린다 (새 배열, F30) */
export const resizeOvernights = (overnights: readonly (string | null)[], length: number): (string | null)[] =>
  resizeSlotValues(overnights, length, null);

/**
 * 경유점 length개 중 index 자리의 숙박을 value(다음 날 출발 "HH:mm", 또는 null — 숙박 아님)로 바꾼 새 배열 (F30).
 * 출발점·도착점·범위 밖 자리이거나 value가 "HH:mm"이 아니면 길이만 맞춘 배열을 돌려준다
 */
export const setOvernightAt = (
  overnights: readonly (string | null)[],
  length: number,
  index: number,
  value: string | null,
): (string | null)[] => {
  const next = resizeOvernights(overnights, length);

  if (index <= 0 || index >= next.length - 1) {
    return next;
  }

  if (value !== null && !isOvernightTime(value)) {
    return next;
  }

  next[index] = value;

  return next;
};

/** 설정에서 경유점 자리 배열(머묾·숙박)만 꺼낸다. 숙박 필드가 없는 옛 설정은 빈 배열 */
export const pickWaypointSlots = (
  settings: Pick<TimetableSettings, 'stayMinutes' | 'overnights'>,
): TimetableWaypointSlots => ({
  stayMinutes: settings.stayMinutes,
  overnights: settings.overnights ?? [],
});

/** 머묾(빈 자리 0)·숙박(빈 자리 null)에 같은 자리 변환을 함께 적용한다 — 두 배열이 늘 같은 자리를 따라 움직인다 */
const mapWaypointSlots = (
  slots: TimetableWaypointSlots,
  transform: <T>(values: readonly T[], fill: T) => T[],
): TimetableWaypointSlots => ({
  stayMinutes: transform<number>(slots.stayMinutes, 0),
  overnights: transform<string | null>(slots.overnights, null),
});

/** 경유점 자리 배열을 length 길이로 맞춘다 */
export const resizeWaypointSlots = (slots: TimetableWaypointSlots, length: number): TimetableWaypointSlots =>
  mapWaypointSlots(slots, (values, fill) => resizeSlotValues(values, length, fill));

/** 경유점 currentLength개 뒤에 addedCount개가 붙을 때의 자리 배열 (추가된 자리는 머묾 0·숙박 아님) */
export const appendWaypointSlots = (
  slots: TimetableWaypointSlots,
  currentLength: number,
  addedCount: number,
): TimetableWaypointSlots =>
  mapWaypointSlots(slots, (values, fill) => appendSlotValues(values, currentLength, addedCount, fill));

/** 경유점 length개 중 index 자리를 뺀 자리 배열 */
export const removeWaypointSlotsAt = (
  slots: TimetableWaypointSlots,
  length: number,
  index: number,
): TimetableWaypointSlots =>
  mapWaypointSlots(slots, (values, fill) => removeSlotValueAt(values, length, index, fill));

/** 경유점 length개를 뒤집을 때의 자리 배열 */
export const reverseWaypointSlots = (slots: TimetableWaypointSlots, length: number): TimetableWaypointSlots =>
  mapWaypointSlots(slots, (values, fill) => reverseSlotValues(values, length, fill));

/** 경유점이 없을 때의 빈 자리 배열 (전체 초기화) */
export const createEmptyWaypointSlots = (): TimetableWaypointSlots => ({ stayMinutes: [], overnights: [] });

/**
 * 저장된(또는 알 수 없는) 값을 설정으로 읽는다. 없거나 객체가 아니면 기본값,
 * 범위를 벗어난 값·모르는 enum 값은 그 항목의 기본값, 머묾 배열은 경유점 수에 맞춘다 (범위 밖 칸은 0).
 * 숙박 배열(F30)도 경유점 수에 맞추고, "HH:mm"이 아니거나 범위 밖인 칸·출발점·도착점 칸은 null로 둔다
 */
export const normalizeTimetableSettings = (value: unknown, waypointCount: number): TimetableSettings => {
  const defaults = createDefaultTimetableSettings(waypointCount);

  if (!isRecord(value)) {
    return defaults;
  }

  const rawStay: unknown[] = Array.isArray(value.stayMinutes) ? value.stayMinutes : [];
  const rawOvernights: unknown[] = Array.isArray(value.overnights) ? value.overnights : [];
  const lastIndex = defaults.stayMinutes.length - 1;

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
    overnights: defaults.stayMinutes.map((_, index) => {
      const time = rawOvernights[index];

      if (index === 0 || index === lastIndex) {
        return null;
      }

      return isOvernightTime(time) ? time : null;
    }),
  };
};
