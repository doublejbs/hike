import type { OffRouteStatus } from '@shared/domain/field/OffRouteDetector';
import type { SunsetRisk } from '@shared/domain/field/SunsetRisk';
import { OffRouteState } from '@shared/model/OffRouteState';
import type { RouteProgress } from '@shared/model/RouteProgress';
import { SunsetRiskLevel } from '@shared/model/SunsetRiskLevel';
import {
  formatClock,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatElevation,
} from '@renderer/util/Format';
import { HikingBannerKind } from '@mobile/model/HikingBannerKind';
import { HikingBottomCard } from '@mobile/model/HikingBottomCard';
import { HikingBannerTone } from '@mobile/model/HikingBannerTone';
import { HikingLocationStatus } from '@mobile/model/HikingLocationStatus';
import { LocationWatchErrorKind } from '@mobile/model/LocationWatchErrorKind';

/** 위치 권한이 없을 때 계획 상세 안내 (docs/MobileSpec.md 12.1) */
export const LOCATION_PERMISSION_DENIED_MESSAGE =
  '위치 권한이 없어 현재 위치를 표시할 수 없습니다. 설정에서 위치 접근을 허용해 주세요.';
/** 대략적 위치만 허용했을 때 (docs/MobileSpec.md 12.1) */
export const LOCATION_APPROXIMATE_ONLY_MESSAGE =
  '정확한 위치를 허용해야 경로 진행을 계산할 수 있습니다. 설정에서 정확한 위치를 켜 주세요.';
/** 위치 감시를 시작하지 못했을 때 — 위치 서비스가 꺼져 권한 요청이 실패한 경우 포함 (다시 시도 버튼과 함께) */
export const LOCATION_WATCH_FAILED_MESSAGE =
  '위치를 가져오지 못했습니다. 기기의 위치 서비스가 켜져 있는지 확인한 뒤 다시 시도해 주세요.';
/** 감시 중 위치 신호를 못 받을 때 (감시는 계속된다) */
export const LOCATION_SIGNAL_ERROR_MESSAGE =
  '위치 신호를 받지 못하고 있습니다. 하늘이 트인 곳에서 잠시 기다려 주세요.';
/** 마지막 채택 점이 60초보다 오래됐을 때 안내 앞부분 */
export const WEAK_SIGNAL_TEXT = '위치 신호가 약합니다';
export const LOCATING_TEXT = '위치를 찾는 중…';
export const NO_ROUTE_TEXT = '경로가 짧아 진행률을 계산할 수 없습니다.';
/** 경로 이탈 중 현재 고도가 GPS 고도임을 알리는 표시 */
export const ELEVATION_GPS_MARKER = 'GPS';

const EMPTY_TEXT = '—';
const MS_PER_MINUTE = 60_000;
const PERCENT = 100;
const SUNSET_COUNTDOWN_LABEL = '일몰까지';
const SUNSET_WARNING_LABEL = '일몰 경고';
const SUNSET_PASSED_LABEL = '일몰';
const SUNSET_PASSED_TEXT = '지남';

/** 진행 카드 문구 (진행률이 있을 때만 보인다 — 없으면 계획 요약, docs/MobileSpec.md 14.1) */
export interface HikingProgressCardText {
  /** "42%" */
  percentText: string;
  /** 막대 길이 0–100 */
  barPercent: number;
  remainingDistanceText: string;
  /** "+320 m" */
  remainingAscentText: string;
  /** 오늘이면 "15:42", 다른 날이면 "12.06 (일) 01:10" */
  arrivalText: string;
  sunsetLabel: string;
  sunsetText: string;
  /** 일몰 경고·위험·지남이면 true (강조 색) */
  isSunsetAlert: boolean;
  /** 현재 고도 칸을 보이면 true (진행률이 있을 때만) */
  isElevationVisible: boolean;
  /** "1,234 m". 경로 이탈 중 GPS 고도도 없으면 "—" */
  elevationText: string;
  /** 경로 이탈 중 GPS 고도를 보이면 true — 값 옆에 "GPS" 표시 */
  isElevationFromGps: boolean;
}

/** 화면 배너 하나 */
export interface HikingBanner {
  /** 목록 key — 문구가 바뀌어도 같은 배너로 본다 */
  kind: HikingBannerKind;
  text: string;
  tone: HikingBannerTone;
}

export interface HikingProgressCardInput {
  progress: RouteProgress | null;
  sunset: SunsetRisk | null;
  nowMs: number;
  /** 경로 이탈 상태 — 이탈 중에는 경로 고도 대신 GPS 고도를 쓴다 */
  offRouteState: OffRouteState;
  /** 마지막 채택 점의 GPS 고도 (m). 기기가 주지 않으면 null */
  gpsAltitude: number | null;
}

/** 진행률(0–1) → 0–100 정수. 끝에 닿기 전에는 100%를 보이지 않는다 */
export const toProgressPercent = (fraction: number): number => {
  if (!Number.isFinite(fraction) || fraction <= 0) {
    return 0;
  }

  if (fraction >= 1) {
    return PERCENT;
  }

  return Math.min(PERCENT - 1, Math.floor(fraction * PERCENT));
};

const isSameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 도착 예상 시각: 오늘이면 시:분, 다른 날이면 날짜까지 */
export const formatArrival = (arrivalMs: number, nowMs: number): string => {
  if (!Number.isFinite(arrivalMs)) {
    return EMPTY_TEXT;
  }

  const arrival = new Date(arrivalMs);

  return isSameLocalDay(arrival, new Date(nowMs)) ? formatClock(arrival) : formatDateTime(arrival);
};

/** 카드의 일몰 칸: 여유가 있으면 남은 시간, 경고·위험이면 일몰 시각, 지났으면 "지남" */
const describeSunsetCell = (
  sunset: SunsetRisk | null,
  nowMs: number,
): Pick<HikingProgressCardText, 'sunsetLabel' | 'sunsetText' | 'isSunsetAlert'> => {
  if (sunset === null || sunset.sunsetMs === null) {
    return { sunsetLabel: SUNSET_COUNTDOWN_LABEL, sunsetText: EMPTY_TEXT, isSunsetAlert: false };
  }

  if (sunset.level === SunsetRiskLevel.AFTER_SUNSET) {
    return { sunsetLabel: SUNSET_PASSED_LABEL, sunsetText: SUNSET_PASSED_TEXT, isSunsetAlert: true };
  }

  if (sunset.level === SunsetRiskLevel.WARNING || sunset.level === SunsetRiskLevel.DANGER) {
    return {
      sunsetLabel: SUNSET_WARNING_LABEL,
      sunsetText: formatClock(new Date(sunset.sunsetMs)),
      isSunsetAlert: true,
    };
  }

  return {
    sunsetLabel: SUNSET_COUNTDOWN_LABEL,
    sunsetText: formatDuration(Math.max(0, (sunset.sunsetMs - nowMs) / 1000)),
    isSunsetAlert: false,
  };
};

type ElevationCell = Pick<HikingProgressCardText, 'isElevationVisible' | 'elevationText' | 'isElevationFromGps'>;

/**
 * 카드의 현재 고도 칸 (docs/MobileSpec.md 12.9): 경로 고도(진행 지점 보간)를 쓰고, 경로 이탈 중에는
 * 경로 고도가 내 위치 고도가 아니므로 GPS 고도를 "GPS" 표시와 함께 쓴다. GPS 고도도 없으면 "—"
 */
const describeElevationCell = (
  progress: RouteProgress | null,
  offRouteState: OffRouteState,
  gpsAltitude: number | null,
): ElevationCell => {
  if (progress === null) {
    return { isElevationVisible: false, elevationText: EMPTY_TEXT, isElevationFromGps: false };
  }

  if (offRouteState !== OffRouteState.OFF_ROUTE) {
    return { isElevationVisible: true, elevationText: formatElevation(progress.elevation), isElevationFromGps: false };
  }

  if (gpsAltitude === null || !Number.isFinite(gpsAltitude)) {
    return { isElevationVisible: true, elevationText: EMPTY_TEXT, isElevationFromGps: false };
  }

  return { isElevationVisible: true, elevationText: formatElevation(gpsAltitude), isElevationFromGps: true };
};

/** 진행 카드 (docs/MobileSpec.md 12.6·12.9). 진행률이 없으면 칸을 모두 "—"로 둔다 (화면은 계획 요약을 보인다) */
export const describeProgressCard = ({
  progress,
  sunset,
  nowMs,
  offRouteState,
  gpsAltitude,
}: HikingProgressCardInput): HikingProgressCardText => {
  const sunsetCell = describeSunsetCell(progress === null ? null : sunset, nowMs);
  const elevationCell = describeElevationCell(progress, offRouteState, gpsAltitude);

  if (progress === null) {
    return {
      percentText: EMPTY_TEXT,
      barPercent: 0,
      remainingDistanceText: EMPTY_TEXT,
      remainingAscentText: EMPTY_TEXT,
      arrivalText: EMPTY_TEXT,
      ...sunsetCell,
      ...elevationCell,
    };
  }

  const percent = toProgressPercent(progress.fraction);

  return {
    percentText: `${percent}%`,
    barPercent: percent,
    remainingDistanceText: formatDistance(Math.max(0, progress.remainingDistance)),
    remainingAscentText: `+${formatElevation(Math.max(0, progress.remainingAscent))}`,
    arrivalText: formatArrival(progress.arrivalMs, nowMs),
    ...sunsetCell,
    ...elevationCell,
  };
};

/** 경로 이탈 배너 "경로에서 벗어났습니다 · 경로까지 N m" — 이탈 상태에서만 (해제될 때까지 유지) */
export const describeOffRouteBanner = (
  offRoute: OffRouteStatus,
  progress: RouteProgress | null,
): HikingBanner | null => {
  if (offRoute.state !== OffRouteState.OFF_ROUTE || progress === null) {
    return null;
  }

  const meters = Math.max(0, Math.round(progress.distanceToRoute));

  return {
    kind: HikingBannerKind.OFF_ROUTE,
    text: `경로에서 벗어났습니다 · 경로까지 ${meters.toLocaleString('en-US')} m`,
    tone: HikingBannerTone.DANGER,
  };
};

/** 일몰 배너 (docs/MobileSpec.md 12.5): 경고는 주황, 일몰 뒤 도착은 빨강, 이미 지났으면 헤드랜턴 안내 */
export const describeSunsetBanner = (sunset: SunsetRisk | null): HikingBanner | null => {
  if (sunset === null) {
    return null;
  }

  if (sunset.level === SunsetRiskLevel.AFTER_SUNSET) {
    return {
      kind: HikingBannerKind.SUNSET,
      text: '일몰이 지났습니다 · 헤드랜턴을 준비하세요',
      tone: HikingBannerTone.DANGER,
    };
  }

  if (sunset.sunsetMs === null) {
    return null;
  }

  const text = `일몰 전에 내려오기 어려울 수 있습니다 · 일몰 ${formatClock(new Date(sunset.sunsetMs))}`;

  if (sunset.level === SunsetRiskLevel.DANGER) {
    return { kind: HikingBannerKind.SUNSET, text, tone: HikingBannerTone.DANGER };
  }

  if (sunset.level === SunsetRiskLevel.WARNING) {
    return { kind: HikingBannerKind.SUNSET, text, tone: HikingBannerTone.WARNING };
  }

  return null;
};

/** 이탈 기준 선택지 문구 "50 m" */
export const formatThresholdOption = (meters: number): string => `${meters} m`;

const LOCATION_WATCH_ERROR_MESSAGES: Record<LocationWatchErrorKind, string> = {
  [LocationWatchErrorKind.SIGNAL_LOST]: LOCATION_SIGNAL_ERROR_MESSAGE,
};

/** 감시 중 오류 종류 → 화면 문구 */
export const describeLocationWatchError = (kind: LocationWatchErrorKind): string =>
  LOCATION_WATCH_ERROR_MESSAGES[kind];

/** 약한 신호 안내 "위치 신호가 약합니다 · 마지막 위치 N분 전" (1분 미만은 1분으로) */
export const describeWeakSignal = (fixAgeMs: number): string => {
  const minutes = Number.isFinite(fixAgeMs) ? Math.max(1, Math.floor(fixAgeMs / MS_PER_MINUTE)) : 1;

  return `${WEAK_SIGNAL_TEXT} · 마지막 위치 ${minutes.toLocaleString('en-US')}분 전`;
};

/** 위치 안내 (권한 거부·대략 위치·감시 실패는 다시 시도 버튼, 약한 신호·신호 없음은 문구만) */
export interface HikingLocationNotice {
  message: string;
  canRetry: boolean;
}

export interface HikingLocationNoticeInput {
  status: HikingLocationStatus;
  /** 감시 오류 문구 (없으면 null) */
  error: string | null;
  /** 마지막 채택 점이 60초보다 오래됐으면 그 경과 시간(ms), 아니면 null */
  staleFixAgeMs: number | null;
}

/**
 * 계획 상세(현재 위치 화면) 위치 안내: 권한 거부 → 대략 위치만 → 감시 실패(오류 문구) → 약한 신호 → 감시 오류 순으로 하나만.
 * 보일 것이 없으면 null
 */
export const describeLocationNotice = ({
  status,
  error,
  staleFixAgeMs,
}: HikingLocationNoticeInput): HikingLocationNotice | null => {
  if (status === HikingLocationStatus.DENIED) {
    return { message: LOCATION_PERMISSION_DENIED_MESSAGE, canRetry: true };
  }

  if (status === HikingLocationStatus.APPROXIMATE_ONLY) {
    return { message: LOCATION_APPROXIMATE_ONLY_MESSAGE, canRetry: true };
  }

  if (status === HikingLocationStatus.FAILED) {
    return { message: error ?? LOCATION_WATCH_FAILED_MESSAGE, canRetry: true };
  }

  if (staleFixAgeMs !== null) {
    return { message: describeWeakSignal(staleFixAgeMs), canRetry: false };
  }

  if (error === null) {
    return null;
  }

  return { message: error, canRetry: false };
};

/** 하단 카드 선택 (docs/MobileSpec.md 14.1): 진행률이 있으면 진행 카드, 없으면(위치 전·권한 없음) 계획 요약 */
export const resolveHikingBottomCard = (progress: RouteProgress | null): HikingBottomCard =>
  progress === null ? HikingBottomCard.PLAN_SUMMARY : HikingBottomCard.PROGRESS;

export interface PlanSummaryStatusInput {
  /** 경로가 2점 미만이라 진행률을 계산할 수 없으면 false */
  hasRoute: boolean;
  locationNotice: HikingLocationNotice | null;
}

/**
 * 계획 요약 카드 아래쪽 상태 문구: 경로가 짧으면 진행률 계산 불가, 위치를 기다리는 중이면 "위치를 찾는 중…".
 * 권한 거부·대략 위치·감시 실패(다시 시도 안내)면 위치 안내가 이미 알리므로 null
 */
export const describePlanSummaryStatus = ({
  hasRoute,
  locationNotice,
}: PlanSummaryStatusInput): string | null => {
  if (!hasRoute) {
    return NO_ROUTE_TEXT;
  }

  if (locationNotice?.canRetry === true) {
    return null;
  }

  return LOCATING_TEXT;
};
