import { describe, expect, it } from 'vitest';
import {
  createOffRouteStatus,
  DEFAULT_OFF_ROUTE_THRESHOLD_METERS,
  OFF_ROUTE_DURATION_MS,
  OFF_ROUTE_RELEASE_RATIO,
  OFF_ROUTE_THRESHOLD_OPTIONS,
  parseOffRouteThreshold,
  updateOffRoute,
  type OffRouteStatus,
} from '@shared/domain/field/OffRouteDetector';
import { OffRouteState } from '@shared/model/OffRouteState';

const THRESHOLD = 50;

/** [경로까지 거리, 시각(ms)] 순서대로 갱신하고 최종 상태와 이탈 전환 횟수를 돌려준다 */
const runSequence = (
  steps: [number, number][],
  thresholdMeters = THRESHOLD,
  initial: OffRouteStatus = createOffRouteStatus(),
): { status: OffRouteStatus; enterCount: number } => {
  let status = initial;
  let enterCount = 0;

  for (const [distance, nowMs] of steps) {
    const result = updateOffRoute(status, distance, nowMs, thresholdMeters);

    status = result.status;

    if (result.didEnterOffRoute) {
      enterCount += 1;
    }
  }

  return { status, enterCount };
};

describe('OffRouteDetector', () => {
  it('상수와 초기 상태', () => {
    expect(OFF_ROUTE_DURATION_MS).toBe(30_000);
    expect(OFF_ROUTE_RELEASE_RATIO).toBe(0.6);
    expect(OFF_ROUTE_THRESHOLD_OPTIONS).toEqual([30, 50, 100]);
    expect(DEFAULT_OFF_ROUTE_THRESHOLD_METERS).toBe(50);
    expect(createOffRouteStatus()).toEqual({ state: OffRouteState.ON_ROUTE, suspectSinceMs: null });
  });

  it('기준 미만이면 경로 위에 머문다', () => {
    const { status, enterCount } = runSequence([
      [10, 0],
      [49.9, 1_000],
    ]);

    expect(status.state).toBe(OffRouteState.ON_ROUTE);
    expect(enterCount).toBe(0);
  });

  it('기준 이상 첫 점에서 의심 시작 시각을 기록한다', () => {
    const { status } = runSequence([[50, 5_000]]);

    expect(status).toEqual({ state: OffRouteState.SUSPECT, suspectSinceMs: 5_000 });
  });

  it('30초 미만 이탈은 의심만 하고, 기준 아래로 돌아오면 경로 위로 돌아간다', () => {
    const suspect = runSequence([
      [60, 0],
      [70, 10_000],
      [80, 29_999],
    ]);

    expect(suspect.status).toEqual({ state: OffRouteState.SUSPECT, suspectSinceMs: 0 });
    expect(suspect.enterCount).toBe(0);

    const back = runSequence([[40, 30_000]], THRESHOLD, suspect.status);

    expect(back.status).toEqual({ state: OffRouteState.ON_ROUTE, suspectSinceMs: null });
    expect(back.enterCount).toBe(0);
  });

  it('30초 이상 계속 기준 이상이면 이탈로 한 번만 전환한다', () => {
    const { status, enterCount } = runSequence([
      [60, 0],
      [70, 15_000],
      [80, 30_000],
      [90, 31_000],
      [100, 60_000],
    ]);

    expect(status.state).toBe(OffRouteState.OFF_ROUTE);
    expect(enterCount).toBe(1);
  });

  it('전환 시점에만 didEnterOffRoute가 true다', () => {
    const suspect = updateOffRoute(createOffRouteStatus(), 60, 0, THRESHOLD);
    const entered = updateOffRoute(suspect.status, 60, 30_000, THRESHOLD);
    const stay = updateOffRoute(entered.status, 60, 31_000, THRESHOLD);

    expect(suspect.didEnterOffRoute).toBe(false);
    expect(entered.didEnterOffRoute).toBe(true);
    expect(stay.didEnterOffRoute).toBe(false);
    expect(stay.status.state).toBe(OffRouteState.OFF_ROUTE);
  });

  it('이탈은 기준의 0.6배 이하로 돌아와야 해제된다 (히스테리시스)', () => {
    const offRoute = runSequence([
      [60, 0],
      [60, 30_000],
    ]).status;

    expect(updateOffRoute(offRoute, 45, 31_000, THRESHOLD).status.state).toBe(OffRouteState.OFF_ROUTE);
    expect(updateOffRoute(offRoute, 30.1, 31_000, THRESHOLD).status.state).toBe(OffRouteState.OFF_ROUTE);

    const released = updateOffRoute(offRoute, 30, 31_000, THRESHOLD);

    expect(released.status).toEqual({ state: OffRouteState.ON_ROUTE, suspectSinceMs: null });
    expect(released.didEnterOffRoute).toBe(false);
  });

  it('해제 후 다시 벗어나면 새로 30초를 센다', () => {
    const { status, enterCount } = runSequence([
      [60, 0],
      [60, 30_000],
      [10, 40_000],
      [60, 50_000],
      [60, 70_000],
    ]);

    expect(status).toEqual({ state: OffRouteState.SUSPECT, suspectSinceMs: 50_000 });
    expect(enterCount).toBe(1);
  });

  it('기준을 바꾸면 새 기준으로 판정한다', () => {
    // 70 m: 기준 50이면 의심, 100이면 경로 위
    const suspect = updateOffRoute(createOffRouteStatus(), 70, 0, 50).status;

    expect(suspect.state).toBe(OffRouteState.SUSPECT);
    expect(updateOffRoute(suspect, 70, 10_000, 100).status.state).toBe(OffRouteState.ON_ROUTE);

    // 40 m: 기준 30이면 30초 뒤 이탈, 해제는 18 m 이하
    const offRoute = runSequence(
      [
        [40, 0],
        [40, 30_000],
      ],
      30,
    ).status;

    expect(offRoute.state).toBe(OffRouteState.OFF_ROUTE);
    expect(updateOffRoute(offRoute, 25, 31_000, 30).status.state).toBe(OffRouteState.OFF_ROUTE);
    // 기준을 100으로 올리면 해제 거리는 60 m
    expect(updateOffRoute(offRoute, 25, 31_000, 100).status.state).toBe(OffRouteState.ON_ROUTE);
  });

  it('거리가 숫자가 아니면 상태를 바꾸지 않는다', () => {
    const suspect = updateOffRoute(createOffRouteStatus(), 60, 0, THRESHOLD).status;
    const result = updateOffRoute(suspect, Number.NaN, 40_000, THRESHOLD);

    expect(result.status).toEqual(suspect);
    expect(result.didEnterOffRoute).toBe(false);
  });

  it('이탈 기준 저장값을 파싱한다', () => {
    expect(parseOffRouteThreshold(30)).toBe(30);
    expect(parseOffRouteThreshold(100)).toBe(100);
    expect(parseOffRouteThreshold('100')).toBe(100);
    expect(parseOffRouteThreshold(' 30 ')).toBe(30);
    expect(parseOffRouteThreshold(70)).toBe(50);
    expect(parseOffRouteThreshold('')).toBe(50);
    expect(parseOffRouteThreshold('abc')).toBe(50);
    expect(parseOffRouteThreshold(null)).toBe(50);
    expect(parseOffRouteThreshold(undefined)).toBe(50);
    expect(parseOffRouteThreshold({})).toBe(50);
    expect(parseOffRouteThreshold(Number.NaN)).toBe(50);
  });
});
