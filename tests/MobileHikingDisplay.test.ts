import { describe, expect, it } from 'vitest';
import { createOffRouteStatus } from '@shared/domain/field/OffRouteDetector';
import { OffRouteState } from '@shared/model/OffRouteState';
import type { RouteProgress } from '@shared/model/RouteProgress';
import { SunsetRiskLevel } from '@shared/model/SunsetRiskLevel';
import { HikingBannerKind } from '@mobile/model/HikingBannerKind';
import { HikingBottomCard } from '@mobile/model/HikingBottomCard';
import { HikingBannerTone } from '@mobile/model/HikingBannerTone';
import { HikingLocationStatus } from '@mobile/model/HikingLocationStatus';
import { LocationWatchErrorKind } from '@mobile/model/LocationWatchErrorKind';
import {
  ELEVATION_GPS_MARKER,
  LOCATING_TEXT,
  LOCATION_APPROXIMATE_ONLY_MESSAGE,
  LOCATION_PERMISSION_DENIED_MESSAGE,
  LOCATION_SIGNAL_ERROR_MESSAGE,
  LOCATION_WATCH_FAILED_MESSAGE,
  NO_ROUTE_TEXT,
  describeLocationNotice,
  describeLocationWatchError,
  describeOffRouteBanner,
  describePlanSummaryStatus,
  describeProgressCard,
  describeSunsetBanner,
  describeWeakSignal,
  formatArrival,
  formatThresholdOption,
  resolveHikingBottomCard,
  toProgressPercent,
} from '@mobile/util/HikingDisplay';

// 시간대에 묶이지 않게 로컬 시각으로 만든다
const NOW_MS = new Date(2026, 11, 7, 14, 0).getTime();
const SUNSET_MS = new Date(2026, 11, 7, 17, 20).getTime();

const createProgress = (overrides: Partial<RouteProgress> = {}): RouteProgress => ({
  distanceAlong: 4200,
  distanceToRoute: 8,
  fraction: 0.425,
  remainingDistance: 5680,
  remainingAscent: 321.6,
  remainingDescent: 640,
  remainingDurationSeconds: 7200,
  arrivalMs: new Date(2026, 11, 7, 16, 5).getTime(),
  elevation: 1234.4,
  ...overrides,
});

/** 경로 위·GPS 고도 없음 (고도 칸 외 테스트의 기본값) */
const ON_ROUTE_INPUT = { offRouteState: OffRouteState.ON_ROUTE, gpsAltitude: null };

describe('describeProgressCard (진행 카드)', () => {
  it('진행률이 없으면 칸을 모두 비운다 (화면은 계획 요약을 보인다)', () => {
    const card = describeProgressCard({ progress: null, sunset: null, nowMs: NOW_MS, ...ON_ROUTE_INPUT });

    expect(card.percentText).toBe('—');
    expect(card.barPercent).toBe(0);
    expect(card.remainingDistanceText).toBe('—');
    expect(card.isElevationVisible).toBe(false);
  });

  it('진행률·남은 거리·남은 오르막·도착 예상·일몰까지 남은 시간', () => {
    const card = describeProgressCard({
      progress: createProgress(),
      sunset: { level: SunsetRiskLevel.SAFE, sunsetMs: SUNSET_MS },
      nowMs: NOW_MS,
      ...ON_ROUTE_INPUT,
    });

    expect(card).toMatchObject({
      percentText: '42%',
      barPercent: 42,
      remainingDistanceText: '5.68 km',
      remainingAscentText: '+322 m',
      arrivalText: '16:05',
      sunsetLabel: '일몰까지',
      sunsetText: '3h 20m',
      isSunsetAlert: false,
    });
  });

  it('일몰 경고·위험이면 일몰 시각을 강조해 보인다', () => {
    for (const level of [SunsetRiskLevel.WARNING, SunsetRiskLevel.DANGER]) {
      const card = describeProgressCard({
        progress: createProgress(),
        sunset: { level, sunsetMs: SUNSET_MS },
        nowMs: NOW_MS,
        ...ON_ROUTE_INPUT,
      });

      expect(card.sunsetLabel).toBe('일몰 경고');
      expect(card.sunsetText).toBe('17:20');
      expect(card.isSunsetAlert).toBe(true);
    }
  });

  it('이미 일몰이 지났으면 "지남"', () => {
    const card = describeProgressCard({
      progress: createProgress(),
      sunset: { level: SunsetRiskLevel.AFTER_SUNSET, sunsetMs: SUNSET_MS },
      nowMs: NOW_MS,
      ...ON_ROUTE_INPUT,
    });

    expect(card.sunsetLabel).toBe('일몰');
    expect(card.sunsetText).toBe('지남');
    expect(card.isSunsetAlert).toBe(true);
  });

  it('일몰이 없는 날이면 일몰 칸은 "—"', () => {
    const card = describeProgressCard({
      progress: createProgress(),
      sunset: { level: SunsetRiskLevel.SAFE, sunsetMs: null },
      nowMs: NOW_MS,
      ...ON_ROUTE_INPUT,
    });

    expect(card.sunsetText).toBe('—');
  });

  it('끝까지 가면 100%, 남은 값이 음수로 오면 0으로 보인다', () => {
    const card = describeProgressCard({
      progress: createProgress({ fraction: 1, remainingDistance: -0.2, remainingAscent: -1 }),
      sunset: null,
      nowMs: NOW_MS,
      ...ON_ROUTE_INPUT,
    });

    expect(card.percentText).toBe('100%');
    expect(card.remainingDistanceText).toBe('0 m');
    expect(card.remainingAscentText).toBe('+0 m');
  });
});

describe('describeProgressCard 현재 고도 칸 (docs/MobileSpec.md 12.9)', () => {
  const describeWith = (
    progress: RouteProgress | null,
    offRouteState: OffRouteState,
    gpsAltitude: number | null,
  ) => describeProgressCard({ progress, sunset: null, nowMs: NOW_MS, offRouteState, gpsAltitude });

  it('경로 위에서는 경로 고도를 formatElevation 형식(정수, 천 단위 쉼표)으로 보인다', () => {
    const card = describeWith(createProgress({ elevation: 1234.4 }), OffRouteState.ON_ROUTE, 980);

    expect(card).toMatchObject({
      isElevationVisible: true,
      elevationText: '1,234 m',
      isElevationFromGps: false,
    });
  });

  it('이탈 의심 중에는 아직 경로 고도를 쓴다', () => {
    const card = describeWith(createProgress({ elevation: 512 }), OffRouteState.SUSPECT, 600);

    expect(card.elevationText).toBe('512 m');
    expect(card.isElevationFromGps).toBe(false);
  });

  it('경로 이탈 중에는 GPS 고도를 쓰고 "GPS"로 표시한다', () => {
    const card = describeWith(createProgress({ elevation: 512 }), OffRouteState.OFF_ROUTE, 1603.6);

    expect(card).toMatchObject({
      isElevationVisible: true,
      elevationText: '1,604 m',
      isElevationFromGps: true,
    });
    expect(ELEVATION_GPS_MARKER).toBe('GPS');
  });

  it('경로 이탈 중 GPS 고도도 없으면 "—"', () => {
    for (const gpsAltitude of [null, Number.NaN]) {
      const card = describeWith(createProgress({ elevation: 512 }), OffRouteState.OFF_ROUTE, gpsAltitude);

      expect(card.isElevationVisible).toBe(true);
      expect(card.elevationText).toBe('—');
      expect(card.isElevationFromGps).toBe(false);
    }
  });

  it('진행률이 없으면 고도 칸을 보이지 않는다', () => {
    const card = describeWith(null, OffRouteState.OFF_ROUTE, 700);

    expect(card.isElevationVisible).toBe(false);
  });
});

describe('toProgressPercent', () => {
  it('끝에 닿기 전에는 99%까지, 범위 밖·숫자 아님은 맞춘다', () => {
    expect(toProgressPercent(0.999)).toBe(99);
    expect(toProgressPercent(1)).toBe(100);
    expect(toProgressPercent(1.2)).toBe(100);
    expect(toProgressPercent(-0.1)).toBe(0);
    expect(toProgressPercent(Number.NaN)).toBe(0);
  });
});

describe('formatArrival', () => {
  it('오늘이면 시:분, 다른 날이면 날짜까지', () => {
    expect(formatArrival(new Date(2026, 11, 7, 9, 5).getTime(), NOW_MS)).toBe('09:05');
    expect(formatArrival(new Date(2026, 11, 8, 1, 10).getTime(), NOW_MS)).toBe('12.08 (화) 01:10');
    expect(formatArrival(Number.NaN, NOW_MS)).toBe('—');
  });
});

describe('describeOffRouteBanner (경로 이탈 배너)', () => {
  it('이탈 상태에서만 "경로에서 벗어났습니다 · 경로까지 N m"', () => {
    const progress = createProgress({ distanceToRoute: 63.4 });

    expect(
      describeOffRouteBanner({ state: OffRouteState.OFF_ROUTE, suspectSinceMs: NOW_MS }, progress),
    ).toEqual({
      kind: HikingBannerKind.OFF_ROUTE,
      text: '경로에서 벗어났습니다 · 경로까지 63 m',
      tone: HikingBannerTone.DANGER,
    });
    expect(
      describeOffRouteBanner({ state: OffRouteState.SUSPECT, suspectSinceMs: NOW_MS }, progress),
    ).toBeNull();
    expect(describeOffRouteBanner(createOffRouteStatus(), progress)).toBeNull();
    expect(
      describeOffRouteBanner({ state: OffRouteState.OFF_ROUTE, suspectSinceMs: NOW_MS }, null),
    ).toBeNull();
  });

  it('먼 거리는 천 단위 구분', () => {
    const banner = describeOffRouteBanner(
      { state: OffRouteState.OFF_ROUTE, suspectSinceMs: NOW_MS },
      createProgress({ distanceToRoute: 1234.4 }),
    );

    expect(banner?.text).toBe('경로에서 벗어났습니다 · 경로까지 1,234 m');
  });
});

describe('describeSunsetBanner (일몰 배너)', () => {
  it('여유가 있거나 판정이 없으면 배너 없음', () => {
    expect(describeSunsetBanner(null)).toBeNull();
    expect(describeSunsetBanner({ level: SunsetRiskLevel.SAFE, sunsetMs: SUNSET_MS })).toBeNull();
  });

  it('경고는 주황, 일몰 뒤 도착은 빨강 — 같은 문구에 일몰 시각', () => {
    expect(describeSunsetBanner({ level: SunsetRiskLevel.WARNING, sunsetMs: SUNSET_MS })).toEqual({
      kind: HikingBannerKind.SUNSET,
      text: '일몰 전에 내려오기 어려울 수 있습니다 · 일몰 17:20',
      tone: HikingBannerTone.WARNING,
    });
    expect(describeSunsetBanner({ level: SunsetRiskLevel.DANGER, sunsetMs: SUNSET_MS })).toEqual({
      kind: HikingBannerKind.SUNSET,
      text: '일몰 전에 내려오기 어려울 수 있습니다 · 일몰 17:20',
      tone: HikingBannerTone.DANGER,
    });
  });

  it('이미 일몰이 지났으면 헤드랜턴 안내', () => {
    expect(describeSunsetBanner({ level: SunsetRiskLevel.AFTER_SUNSET, sunsetMs: SUNSET_MS })).toEqual({
      kind: HikingBannerKind.SUNSET,
      text: '일몰이 지났습니다 · 헤드랜턴을 준비하세요',
      tone: HikingBannerTone.DANGER,
    });
  });
});

describe('산행 화면 고정 문구', () => {
  it('위치 권한 거부 안내는 스펙 문구 그대로', () => {
    expect(LOCATION_PERMISSION_DENIED_MESSAGE).toBe(
      '위치 권한이 없어 현재 위치를 표시할 수 없습니다. 설정에서 위치 접근을 허용해 주세요.',
    );
  });

  it('이탈 기준 선택지 문구', () => {
    expect(formatThresholdOption(30)).toBe('30 m');
  });
});

describe('위치 안내 (describeLocationNotice)', () => {
  const base = { status: HikingLocationStatus.WATCHING, error: null, staleFixAgeMs: null };

  it('권한 거부·대략 위치만·감시 실패는 다시 시도 버튼과 함께', () => {
    expect(describeLocationNotice({ ...base, status: HikingLocationStatus.DENIED })).toEqual({
      message: LOCATION_PERMISSION_DENIED_MESSAGE,
      canRetry: true,
    });
    expect(describeLocationNotice({ ...base, status: HikingLocationStatus.APPROXIMATE_ONLY })).toEqual({
      message: LOCATION_APPROXIMATE_ONLY_MESSAGE,
      canRetry: true,
    });
    expect(
      describeLocationNotice({
        ...base,
        status: HikingLocationStatus.FAILED,
        error: LOCATION_WATCH_FAILED_MESSAGE,
        staleFixAgeMs: 120_000,
      }),
    ).toEqual({ message: LOCATION_WATCH_FAILED_MESSAGE, canRetry: true });
    expect(describeLocationNotice({ ...base, status: HikingLocationStatus.FAILED })).toEqual({
      message: LOCATION_WATCH_FAILED_MESSAGE,
      canRetry: true,
    });
  });

  it('감시 중 점이 오래되면 약한 신호 안내 — 감시 오류보다 먼저', () => {
    expect(describeLocationNotice({ ...base, staleFixAgeMs: 150_000 })).toEqual({
      message: '위치 신호가 약합니다 · 마지막 위치 2분 전',
      canRetry: false,
    });
    expect(
      describeLocationNotice({ ...base, error: LOCATION_SIGNAL_ERROR_MESSAGE, staleFixAgeMs: 61_000 })?.message,
    ).toBe('위치 신호가 약합니다 · 마지막 위치 1분 전');
  });

  it('감시 오류만 있으면 문구만, 아무것도 없으면 null', () => {
    expect(describeLocationNotice({ ...base, error: LOCATION_SIGNAL_ERROR_MESSAGE })).toEqual({
      message: LOCATION_SIGNAL_ERROR_MESSAGE,
      canRetry: false,
    });
    expect(describeLocationNotice(base)).toBeNull();
    expect(describeLocationNotice({ ...base, status: HikingLocationStatus.REQUESTING })).toBeNull();
  });

  it('약한 신호 분 수: 내림, 1분 미만·숫자 아님은 1분', () => {
    expect(describeWeakSignal(59_000)).toBe('위치 신호가 약합니다 · 마지막 위치 1분 전');
    expect(describeWeakSignal(179_999)).toBe('위치 신호가 약합니다 · 마지막 위치 2분 전');
    expect(describeWeakSignal(Number.NaN)).toBe('위치 신호가 약합니다 · 마지막 위치 1분 전');
  });

  it('감시 오류 종류 → 문구', () => {
    expect(describeLocationWatchError(LocationWatchErrorKind.SIGNAL_LOST)).toBe(LOCATION_SIGNAL_ERROR_MESSAGE);
  });

  it('대략 위치·위치 서비스 꺼짐 문구', () => {
    expect(LOCATION_APPROXIMATE_ONLY_MESSAGE).toBe(
      '정확한 위치를 허용해야 경로 진행을 계산할 수 있습니다. 설정에서 정확한 위치를 켜 주세요.',
    );
    expect(LOCATION_WATCH_FAILED_MESSAGE).toContain('위치 서비스가 켜져 있는지');
  });
});

describe('하단 카드 선택 (docs/MobileSpec.md 14.1)', () => {
  it('진행률이 있으면 진행 카드', () => {
    expect(resolveHikingBottomCard(createProgress())).toBe(HikingBottomCard.PROGRESS);
  });

  it('진행률이 없으면(위치 전·권한 없음) 계획 요약', () => {
    expect(resolveHikingBottomCard(null)).toBe(HikingBottomCard.PLAN_SUMMARY);
  });
});

describe('계획 요약 카드 상태 문구 (describePlanSummaryStatus)', () => {
  it('경로가 짧으면 진행률을 계산할 수 없다고 알린다', () => {
    expect(describePlanSummaryStatus({ hasRoute: false, locationNotice: null })).toBe(NO_ROUTE_TEXT);
    expect(
      describePlanSummaryStatus({
        hasRoute: false,
        locationNotice: { message: LOCATION_PERMISSION_DENIED_MESSAGE, canRetry: true },
      }),
    ).toBe(NO_ROUTE_TEXT);
  });

  it('위치를 기다리는 중이면 "위치를 찾는 중…"', () => {
    expect(describePlanSummaryStatus({ hasRoute: true, locationNotice: null })).toBe(LOCATING_TEXT);
    expect(
      describePlanSummaryStatus({
        hasRoute: true,
        locationNotice: { message: LOCATION_SIGNAL_ERROR_MESSAGE, canRetry: false },
      }),
    ).toBe(LOCATING_TEXT);
  });

  it('권한 거부·대략 위치·감시 실패로 위치를 받을 수 없으면 문구 없이 위치 안내에 맡긴다', () => {
    expect(
      describePlanSummaryStatus({
        hasRoute: true,
        locationNotice: { message: LOCATION_PERMISSION_DENIED_MESSAGE, canRetry: true },
      }),
    ).toBeNull();
  });
});
