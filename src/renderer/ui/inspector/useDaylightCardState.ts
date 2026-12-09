import type { DaylightPlan } from '@shared/model/DaylightPlan';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { describeDaylightDurationNote } from '@renderer/util/TimetableDisplay';

/** 일몰 여유가 이보다 적으면 경고 (분) */
export const MARGIN_WARNING_MINUTES = 60;
export const HOURS_PER_DAY = 24;

/** 어둠 속 이동이 이 시간 이상이면 경고 (분) */
const DARK_WARNING_MINUTES = 30;
const HOUR_MS = 3_600_000;
const DAY_MS = HOURS_PER_DAY * HOUR_MS;

/** 일몰 여유 부족 경고 본문. 시간표(휴식·머묾 포함) 기준이면 "휴식 시간을 고려하면" 대신 그 사실을 밝힌다 (F27-C) */
export const describeTightMarginNotice = (includesBreaks: boolean): string =>
  includesBreaks
    ? `일몰까지 여유가 ${MARGIN_WARNING_MINUTES}분 미만입니다(휴식·머묾 포함). 일정이 늦어지면 해가 진 뒤 하산할 수 있습니다.`
    : `일몰까지 여유가 ${MARGIN_WARNING_MINUTES}분 미만입니다. 휴식 시간을 고려하면 해가 진 뒤 하산할 수 있습니다.`;

const toDayFraction = (date: Date, midnight: number): number =>
  Math.min(1, Math.max(0, (date.getTime() - midnight) / DAY_MS));

/**
 * 카드 전체(여유 값·산행 막대)의 색 단계.
 * 일몰 이후 도착은 위험, 야간 산행·어둠 속 이동이 길거나 여유가 부족하면 경고이며,
 * 성공색은 어둠 속 이동이 기준 미만이고 일몰 여유가 충분할 때만 쓴다.
 */
const resolveDaylightLevel = (daylight: DaylightPlan): ToastLevel => {
  if (daylight.arrivesAfterSunset) {
    return ToastLevel.DANGER;
  }

  const isDark = daylight.isNightHike || daylight.darkMinutes >= DARK_WARNING_MINUTES;

  if (isDark || daylight.marginMinutes < MARGIN_WARNING_MINUTES) {
    return ToastLevel.WARNING;
  }

  return ToastLevel.SUCCESS;
};

/**
 * includesBreaks: 소요 시간이 시간표 기준(휴식·머묾 포함)인지.
 * isFirstDayBasis: 숙박이 있어 일조를 1일차 기준으로 계산했는지 (F30)
 */
export const useDaylightCardState = (
  daylight: DaylightPlan,
  includesBreaks: boolean,
  isFirstDayBasis: boolean,
) => {
  const departure = new Date(daylight.departure);
  const arrival = new Date(daylight.arrival);
  const sunrise = new Date(daylight.sunrise);
  const sunset = new Date(daylight.sunset);
  const dusk = new Date(daylight.dusk);
  const midnight = new Date(departure).setHours(0, 0, 0, 0);
  // 야간 출발이면 다음 날 일출·일몰과 비교하므로, 타임라인에서는 출발일 위치로 옮겨 그린다
  const sunShiftMs = Math.max(0, Math.floor((sunrise.getTime() - midnight) / DAY_MS)) * DAY_MS;
  const dayStart = toDayFraction(new Date(sunrise.getTime() - sunShiftMs), midnight);
  const dayEnd = toDayFraction(new Date(sunset.getTime() - sunShiftMs), midnight);
  const duskEnd = toDayFraction(new Date(dusk.getTime() - sunShiftMs), midnight);
  const hikeStart = toDayFraction(departure, midnight);
  const hikeEnd = toDayFraction(arrival, midnight);
  const durationSeconds = (arrival.getTime() - departure.getTime()) / 1000;
  const level = resolveDaylightLevel(daylight);
  const isOtherwiseSafe = !daylight.isNightHike && !daylight.arrivesAfterSunset;
  const isTight = isOtherwiseSafe && daylight.marginMinutes < MARGIN_WARNING_MINUTES;
  const hasDarkStretch = isOtherwiseSafe && daylight.darkMinutes >= DARK_WARNING_MINUTES;
  // 어둠 속 이동 경고가 이미 있으면 일출 전 출발 안내는 중복이라 생략한다
  const showsPreDawnNotice = daylight.departsBeforeSunrise && !daylight.isNightHike && !hasDarkStretch;

  return {
    departure,
    arrival,
    sunrise,
    sunset,
    dusk,
    dayStart,
    dayEnd,
    duskEnd,
    hikeStart,
    hikeEnd,
    durationSeconds,
    level,
    isTight,
    hasDarkStretch,
    showsPreDawnNotice,
    tightNotice: describeTightMarginNotice(includesBreaks),
    durationNote: describeDaylightDurationNote(includesBreaks, isFirstDayBasis),
    isFirstDayBasis,
  };
};
