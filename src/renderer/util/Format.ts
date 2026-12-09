const CARDINALS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** 거리: 1 km 미만은 m, 이상은 km */
export const formatDistance = (meters: number): string => {
  if (!Number.isFinite(meters)) {
    return '—';
  }

  if (Math.abs(meters) < 1000) {
    return `${Math.round(meters)} m`;
  }

  const km = meters / 1000;

  return `${km.toFixed(Math.abs(km) < 10 ? 2 : 1)} km`;
};

/** 경로 위 지점 이름: "1.45 km 지점" / "445 m 지점" (탈출로 확인 지점 F28·급경사 구간 위치 F29) */
export const formatCheckpointLabel = (distanceMeters: number): string => `${formatDistance(distanceMeters)} 지점`;

export const formatElevation = (meters: number): string =>
  Number.isFinite(meters) ? `${Math.round(meters).toLocaleString('en-US')} m` : '—';

export const formatSignedGrade = (percent: number): string => {
  if (!Number.isFinite(percent)) {
    return '—';
  }

  const sign = percent > 0.05 ? '+' : percent < -0.05 ? '−' : '';

  return `${sign}${Math.abs(percent).toFixed(1)}%`;
};

/** 시간: "3h 05m" / "45m" */
export const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds)) {
    return '—';
  }

  const totalMinutes = Math.round(Math.abs(seconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes}m`;
  }

  return `${hours}h ${pad2(minutes)}m`;
};

/** 부호 있는 분 단위 여유 시간 */
export const formatSignedMinutes = (minutes: number): string => {
  const sign = minutes < 0 ? '−' : '+';

  return `${sign}${formatDuration(Math.abs(minutes) * 60)}`;
};

/** 각도(°): "+12.3°" / "−4.0°" */
export const formatSignedDegrees = (degrees: number): string => {
  if (!Number.isFinite(degrees)) {
    return '—';
  }

  const sign = degrees > 0.05 ? '+' : degrees < -0.05 ? '−' : '';

  return `${sign}${Math.abs(degrees).toFixed(1)}°`;
};

export const formatClock =(date: Date): string => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const DAY_MS = 86_400_000;

/** 로컬 날짜(연·월·일)만 남긴 UTC 자정 ms — 일광 절약 시간에도 날짜 차이가 정수로 나온다 */
const toLocalDayMs = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/** date의 로컬 날짜가 base의 로컬 날짜보다 며칠 뒤인지 (앞이면 음수). 유효하지 않은 날짜면 0 */
export const countLocalDayOffset = (date: Date, base: Date): number => {
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(base.getTime())) {
    return 0;
  }

  return Math.round((toLocalDayMs(date) - toLocalDayMs(base)) / DAY_MS);
};

/** 기준일(출발일)과 다른 날이면 "+1일" / "−1일", 같은 날이면 null */
export const formatDayOffset = (date: Date, base: Date): string | null => {
  const offset = countLocalDayOffset(date, base);

  if (offset === 0) {
    return null;
  }

  const sign = offset > 0 ? '+' : '−';

  return `${sign}${Math.abs(offset)}일`;
};

/** "HH:mm", 기준일(출발일)과 다른 날이면 "HH:mm +1일" / "HH:mm −1일" */
export const formatClockWithDayOffset = (date: Date, base: Date): string => {
  const dayOffset = formatDayOffset(date, base);

  return dayOffset ? `${formatClock(date)} ${dayOffset}` : formatClock(date);
};

/** "12.05 (토) 07:00" */
export const formatDateTime = (date: Date): string =>
  `${pad2(date.getMonth() + 1)}.${pad2(date.getDate())} (${WEEKDAYS[date.getDay()] ?? ''}) ${formatClock(date)}`;

export const formatDayLabel = (date: Date): string =>
  `${pad2(date.getMonth() + 1)}.${pad2(date.getDate())} ${WEEKDAYS[date.getDay()] ?? ''}`;

export const formatLatitude = (lat: number): string => `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}`;

export const formatLongitude = (lng: number): string => `${Math.abs(lng).toFixed(5)}°${lng >= 0 ? 'E' : 'W'}`;

export const formatCoordinate = (lat: number, lng: number): string => `${formatLatitude(lat)} ${formatLongitude(lng)}`;

const toCardinal = (degrees: number): string => {
  const normalized = ((degrees % 360) + 360) % 360;

  return CARDINALS_8[Math.round(normalized / 45) % 8] ?? 'N';
};

/** 방위: "045° NE" */
export const formatBearing = (degrees: number): string => {
  const normalized = ((Math.round(degrees) % 360) + 360) % 360;

  return `${String(normalized).padStart(3, '0')}° ${toCardinal(normalized)}`;
};
