import type { LocationFix } from '@shared/model/LocationFix';

/** 위치 플러그인이 주는 값의 모양 (Capacitor Position과 같은 필드만 — 플랫폼 타입에 묶이지 않게) */
export interface RawPosition {
  timestamp: number;
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
    altitude?: number | null;
    heading?: number | null;
  };
}

const FULL_TURN_DEGREES = 360;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** 진행 방향: 없거나(null·NaN) 음수(-1 — 플랫폼이 "모름"을 이렇게 준다)면 null, 그 밖은 0–360°로 맞춘다 */
export const normalizeHeading = (heading: number | null | undefined): number | null => {
  if (!isFiniteNumber(heading) || heading < 0) {
    return null;
  }

  return heading % FULL_TURN_DEGREES;
};

/**
 * 플러그인 위치 → LocationFix.
 * 좌표·정확도·시각이 숫자가 아니거나 범위를 벗어나면 null(버린다). 고도는 없으면 null.
 */
export const mapPositionToFix = (position: RawPosition): LocationFix | null => {
  const { latitude, longitude, accuracy, altitude, heading } = position.coords;

  if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude) || !isFiniteNumber(accuracy)) {
    return null;
  }

  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) {
    return null;
  }

  if (!isFiniteNumber(position.timestamp)) {
    return null;
  }

  return {
    lng: longitude,
    lat: latitude,
    accuracy,
    timestampMs: position.timestamp,
    heading: normalizeHeading(heading),
    altitude: isFiniteNumber(altitude) ? altitude : null,
  };
};
