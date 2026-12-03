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
