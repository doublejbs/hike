import { describe, expect, it } from 'vitest';
import { ANCHOR_RESET_CONSECUTIVE_FIXES, ANCHOR_RESET_MAX_GAP_MS } from '@shared/domain/field/LocationFilter';
import { computeRouteProgress, createRouteProgressIndex } from '@shared/domain/field/RouteProgressCalculator';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { LocationFix } from '@shared/model/LocationFix';
import { OffRouteState } from '@shared/model/OffRouteState';
import {
  applyLocationFix,
  applyOffRouteTick,
  createHikingSession,
  getAcceptedFixAgeMs,
  isAcceptedFixStale,
  resolveHeading,
  STALE_FIX_MS,
  trackRejectedFix,
} from '@mobile/util/HikingSession';
import type { HikingSession } from '@mobile/util/HikingSession';

const START_MS = Date.UTC(2026, 11, 7, 1, 0);
const THRESHOLD = 50;

// 북쪽으로 약 1.1 km 곧은 경로
const PATH: ElevatedPoint[] = [
  { lng: 127, lat: 37, elevation: 100 },
  { lng: 127, lat: 37.01, elevation: 200 },
];

const createFix = (overrides: Partial<LocationFix> = {}): LocationFix => ({
  lng: 127,
  lat: 37.005,
  accuracy: 8,
  timestampMs: START_MS,
  heading: null,
  altitude: null,
  ...overrides,
});

describe('resolveHeading (진행 방향)', () => {
  it('기기 heading이 있으면 그대로 쓴다', () => {
    expect(resolveHeading(createFix({ heading: 45 }), null, true, null)).toBe(45);
  });

  it('없으면 직전 채택 점 → 이번 점의 방위', () => {
    const previous = createFix({ lat: 37.004 });
    const heading = resolveHeading(createFix(), previous, true, null);

    expect(heading).not.toBeNull();
    expect(heading ?? Number.NaN).toBeCloseTo(0, 0);
  });

  it('첫 점·너무 가까운 점·거른 점이면 이전 방향을 유지한다', () => {
    expect(resolveHeading(createFix(), null, true, 120)).toBe(120);
    expect(resolveHeading(createFix({ lat: 37.00501 }), createFix(), true, 120)).toBe(120);
    expect(resolveHeading(createFix({ lat: 37.006 }), createFix(), false, 120)).toBe(120);
  });
});

describe('산행 세션 갱신 (applyLocationFix·applyOffRouteTick)', () => {
  const routeIndex = createRouteProgressIndex(PATH);

  it('경로 위 점은 진행률을 계산한다', () => {
    const { session, didEnterOffRoute } = applyLocationFix(
      createHikingSession(),
      createFix(),
      routeIndex,
      THRESHOLD,
      START_MS,
    );

    expect(didEnterOffRoute).toBe(false);
    expect(session.acceptedFix).not.toBeNull();
    expect(session.progress?.fraction ?? 0).toBeCloseTo(0.5, 1);
    expect(session.offRoute.state).toBe(OffRouteState.ON_ROUTE);
  });

  it('정확도가 나쁜 점은 지도 표시만 바꾸고 진행률은 그대로 둔다', () => {
    const first = applyLocationFix(
      createHikingSession(),
      createFix(),
      routeIndex,
      THRESHOLD,
      START_MS,
    ).session;
    const noisy = createFix({ lat: 37.006, accuracy: 120, timestampMs: START_MS + 5_000 });
    const { session } = applyLocationFix(first, noisy, routeIndex, THRESHOLD, START_MS + 5_000);

    expect(session.latestFix).toBe(noisy);
    expect(session.acceptedFix).toBe(first.acceptedFix);
    expect(session.progress).toBe(first.progress);
  });

  it('경로가 없으면 위치만 반영하고 진행률은 null', () => {
    const { session } = applyLocationFix(createHikingSession(), createFix(), null, THRESHOLD, START_MS);

    expect(session.acceptedFix).not.toBeNull();
    expect(session.progress).toBeNull();
  });

  it('점이 끊겨도 주기 판정으로 30초 뒤 이탈 — 전환 때 한 번만 알린다', () => {
    // 경로에서 동쪽으로 약 90 m
    const offFix = createFix({ lng: 127.001 });
    const first = applyLocationFix(createHikingSession(), offFix, routeIndex, THRESHOLD, START_MS);

    expect(first.session.progress?.distanceToRoute ?? 0).toBeGreaterThan(THRESHOLD);
    expect(first.session.offRoute.state).toBe(OffRouteState.SUSPECT);

    const early = applyOffRouteTick(first.session, THRESHOLD, START_MS + 25_000);

    expect(early.didEnterOffRoute).toBe(false);
    expect(early.session.offRoute.state).toBe(OffRouteState.SUSPECT);

    const entered = applyOffRouteTick(early.session, THRESHOLD, START_MS + 30_000);

    expect(entered.didEnterOffRoute).toBe(true);
    expect(entered.session.offRoute.state).toBe(OffRouteState.OFF_ROUTE);

    const again = applyOffRouteTick(entered.session, THRESHOLD, START_MS + 35_000);

    expect(again.didEnterOffRoute).toBe(false);
    expect(again.session.offRoute.state).toBe(OffRouteState.OFF_ROUTE);
  });

  it('진행률이 없으면 주기 판정은 아무것도 바꾸지 않는다', () => {
    const session = createHikingSession();

    expect(applyOffRouteTick(session, THRESHOLD, START_MS)).toEqual({ session, didEnterOffRoute: false });
  });
});

describe('튄 채택 점에서 기준점 다시 잡기 (docs/MobileSpec.md 12.2)', () => {
  const routeIndex = createRouteProgressIndex(PATH);
  // 위도 0.0001° ≈ 11 m
  const LAT_STEP = 0.0001;

  /** 경로 위 정상 점 → 그 다음 1 km 튄 점을 채택한 세션 (첫 점이 튄 점이라 정확도만 보고 채택) */
  const createJumpedSession = (): HikingSession =>
    applyLocationFix(
      createHikingSession(),
      createFix({ lat: 37.009, timestampMs: START_MS }),
      routeIndex,
      THRESHOLD,
      START_MS,
    ).session;

  /** 튄 점 뒤의 정상 걸음: 37.001 부근에서 5초마다 약 11 m 북쪽 */
  const createWalkFix = (step: number, overrides: Partial<LocationFix> = {}): LocationFix =>
    createFix({ lat: 37.001 + step * LAT_STEP, timestampMs: START_MS + (step + 1) * 5_000, ...overrides });

  const applyFixes = (session: HikingSession, fixes: LocationFix[]): HikingSession =>
    fixes.reduce(
      (current, fix) => applyLocationFix(current, fix, routeIndex, THRESHOLD, fix.timestampMs).session,
      session,
    );

  it('상수는 연속 3개', () => {
    expect(ANCHOR_RESET_CONSECUTIVE_FIXES).toBe(3);
  });

  it('서로 맞는 버려진 점이 3개 모이면 마지막 점을 새 채택 점으로 삼는다', () => {
    const jumped = createJumpedSession();
    const twoRejected = applyFixes(jumped, [createWalkFix(0), createWalkFix(1)]);

    expect(twoRejected.acceptedFix).toBe(jumped.acceptedFix);
    expect(twoRejected.rejectedFixes).toHaveLength(2);

    const third = createWalkFix(2);
    const reset = applyFixes(twoRejected, [third]);

    expect(reset.acceptedFix).toBe(third);
    expect(reset.rejectedFixes).toEqual([]);
    // 정말 멀리 튄 경우는 "범위 밖이 30 m 이상 가까우면 범위 밖" 규칙으로 실제 위치를 찾는다
    expect(reset.progress?.distanceAlong ?? 0).toBeLessThan(200);
    // 다시 잡은 뒤에는 정상 점이 바로 채택된다
    const next = createWalkFix(3);

    expect(applyFixes(reset, [next]).acceptedFix).toBe(next);
  });

  it('후보끼리 맞지 않으면(튐·시각 역행) 그 점부터 다시 센다', () => {
    const jumped = createJumpedSession();
    const afterJump = applyFixes(jumped, [
      createWalkFix(0),
      createWalkFix(1),
      // 5초에 약 550 m — 후보끼리도 튐
      createWalkFix(2, { lat: 37.0065 }),
    ]);

    expect(afterJump.acceptedFix).toBe(jumped.acceptedFix);
    expect(afterJump.rejectedFixes).toHaveLength(1);

    const backwards = applyFixes(jumped, [createWalkFix(1), createWalkFix(0, { timestampMs: START_MS + 1_000 })]);

    expect(backwards.rejectedFixes).toHaveLength(1);
  });

  it('후보끼리 간격이 30초를 넘으면 새 점부터 다시 센다', () => {
    expect(ANCHOR_RESET_MAX_GAP_MS).toBe(30_000);

    const jumped = createJumpedSession();
    const gapped = applyFixes(jumped, [
      createWalkFix(0),
      createWalkFix(1),
      createWalkFix(2, { timestampMs: createWalkFix(1).timestampMs + ANCHOR_RESET_MAX_GAP_MS + 1 }),
    ]);

    expect(gapped.acceptedFix).toBe(jumped.acceptedFix);
    expect(gapped.rejectedFixes).toHaveLength(1);
  });

  it('다시 잡은 시각을 채택 시각으로 저장한다', () => {
    const third = createWalkFix(2);
    const reset = applyFixes(createJumpedSession(), [createWalkFix(0), createWalkFix(1), third]);

    expect(reset.acceptedFix).toBe(third);
    expect(reset.acceptedAtMs).toBe(third.timestampMs);
  });

  it('왕복 경로의 돌아오는 구간에서 다시 잡아도 돌아오는 구간에 남는다', () => {
    // 북쪽으로 약 1.1 km 갔다가 같은 길로 돌아오는 경로
    const outAndBack: ElevatedPoint[] = [...PATH, { lng: 127, lat: 37, elevation: 100 }];
    const index = createRouteProgressIndex(outAndBack);

    if (index === null) {
      throw new Error('경로 색인을 만들지 못했습니다');
    }

    const legMeters = index.totalDistance / 2;
    const anchor = createFix({ lat: 37.004, timestampMs: START_MS });
    const returnProgress = computeRouteProgress(index, anchor, legMeters + 600, START_MS);

    expect(returnProgress.distanceAlong).toBeGreaterThan(legMeters);

    const onReturn: HikingSession = {
      ...createHikingSession(),
      latestFix: anchor,
      acceptedFix: anchor,
      acceptedAtMs: START_MS,
      progress: returnProgress,
    };
    // 60초 뒤 동쪽으로 약 440 m 튄 점 (초속 7 m대라 채택된다)
    const jumpFix = createFix({ lng: 127.005, lat: 37.004, timestampMs: START_MS + 60_000 });
    const jumped = applyLocationFix(onReturn, jumpFix, index, THRESHOLD, jumpFix.timestampMs).session;

    expect(jumped.acceptedFix).toBe(jumpFix);

    const walk = [0, 1, 2].map((step) =>
      createFix({ lat: 37.0035 - step * 0.0001, timestampMs: START_MS + 65_000 + step * 5_000 }),
    );
    const reset = walk.reduce(
      (current, fix) => applyLocationFix(current, fix, index, THRESHOLD, fix.timestampMs).session,
      jumped,
    );
    const last = walk[walk.length - 1];

    expect(reset.acceptedFix).toBe(last);
    expect(reset.progress?.distanceAlong ?? 0).toBeGreaterThan(legMeters);
    // 직전 진행 거리 없이 찾았다면 가는 구간으로 건너뛰었을 위치다
    expect(last && computeRouteProgress(index, last, null, START_MS).distanceAlong).toBeLessThan(legMeters);
  });

  it('정확도가 나쁜 점은 후보에 넣지도, 후보를 끊지도 않는다', () => {
    const jumped = createJumpedSession();
    const third = createWalkFix(2);
    const session = applyFixes(jumped, [
      createWalkFix(0),
      createWalkFix(1, { accuracy: 120, lat: 37.002 }),
      createWalkFix(1),
      third,
    ]);

    expect(session.acceptedFix).toBe(third);
  });

  it('정상 채택이 일어나면 후보를 비운다', () => {
    const first = applyLocationFix(createHikingSession(), createFix(), routeIndex, THRESHOLD, START_MS).session;
    // 5초에 약 110 m — 버려져 후보 1개
    const rejected = applyFixes(first, [createFix({ lat: 37.006, timestampMs: START_MS + 5_000 })]);

    expect(rejected.rejectedFixes).toHaveLength(1);

    const accepted = applyFixes(rejected, [createFix({ lat: 37.0051, timestampMs: START_MS + 10_000 })]);

    expect(accepted.rejectedFixes).toEqual([]);
  });

  it('trackRejectedFix는 최근 3개만 둔다', () => {
    const fixes = [0, 1, 2, 3].map((step) => createWalkFix(step));
    const tracked = fixes.reduce<LocationFix[]>((list, fix) => trackRejectedFix(list, fix), []);

    expect(tracked).toEqual(fixes.slice(1));
  });
});

describe('주기 판정의 오래된 점·도착 예상 (docs/MobileSpec.md 12.4)', () => {
  const routeIndex = createRouteProgressIndex(PATH);

  it('상수는 60초', () => {
    expect(STALE_FIX_MS).toBe(60_000);
  });

  it('도착 예상 시각을 지금 + 남은 시간으로 다시 계산한다', () => {
    const first = applyLocationFix(createHikingSession(), createFix(), routeIndex, THRESHOLD, START_MS).session;
    const remainingSeconds = first.progress?.remainingDurationSeconds ?? 0;
    const tick = applyOffRouteTick(first, THRESHOLD, START_MS + 20_000);

    expect(tick.session.progress?.arrivalMs).toBe(START_MS + 20_000 + remainingSeconds * 1000);
    expect(tick.session.progress?.distanceAlong).toBe(first.progress?.distanceAlong);
  });

  it('마지막 채택 점을 받은 지 60초가 넘으면 이탈 시간 세기만 건너뛴다 — 도착 예상은 다시 계산한다', () => {
    const offFix = createFix({ lng: 127.001 });
    const first = applyLocationFix(createHikingSession(), offFix, routeIndex, THRESHOLD, START_MS).session;
    const remainingSeconds = first.progress?.remainingDurationSeconds ?? 0;

    expect(first.offRoute.state).toBe(OffRouteState.SUSPECT);

    const atLimit = applyOffRouteTick(first, THRESHOLD, START_MS + STALE_FIX_MS);

    expect(atLimit.didEnterOffRoute).toBe(true);

    const staleMs = START_MS + STALE_FIX_MS + 1;
    const stale = applyOffRouteTick(first, THRESHOLD, staleMs);

    expect(stale.didEnterOffRoute).toBe(false);
    expect(stale.session.offRoute).toBe(first.offRoute);
    expect(stale.session.progress?.arrivalMs).toBe(staleMs + remainingSeconds * 1000);
    expect(stale.session.progress?.distanceToRoute).toBe(first.progress?.distanceToRoute);
  });

  it('오래된 점 판정은 GPS 측정 시각이 아니라 점을 받은 기기 시각 기준', () => {
    // GPS 시각이 기기 시계보다 5분 늦게 찍혀도 방금 받은 점은 오래된 점이 아니다
    const lagging = createFix({ lng: 127.001, timestampMs: START_MS - 5 * 60_000 });
    const first = applyLocationFix(createHikingSession(), lagging, routeIndex, THRESHOLD, START_MS).session;

    expect(first.acceptedAtMs).toBe(START_MS);
    expect(getAcceptedFixAgeMs(first, START_MS + 10_000)).toBe(10_000);
    expect(isAcceptedFixStale(first, START_MS + 10_000)).toBe(false);
    expect(applyOffRouteTick(first, THRESHOLD, START_MS + 30_000).didEnterOffRoute).toBe(true);

    // 반대로 GPS 시각이 앞서 있어도 기기 시각으로 60초가 지나면 오래된 점
    const leading = createFix({ timestampMs: START_MS + 10 * 60_000 });
    const second = applyLocationFix(createHikingSession(), leading, routeIndex, THRESHOLD, START_MS).session;

    expect(isAcceptedFixStale(second, START_MS + STALE_FIX_MS + 1)).toBe(true);
  });

  it('isAcceptedFixStale: 채택 점이 없으면 false, 60초를 넘으면 true', () => {
    const empty = createHikingSession();
    const first = applyLocationFix(empty, createFix(), routeIndex, THRESHOLD, START_MS).session;

    expect(isAcceptedFixStale(empty, START_MS + 10 * STALE_FIX_MS)).toBe(false);
    expect(getAcceptedFixAgeMs(empty, START_MS)).toBeNull();
    expect(isAcceptedFixStale(first, START_MS + STALE_FIX_MS)).toBe(false);
    expect(isAcceptedFixStale(first, START_MS + STALE_FIX_MS + 1)).toBe(true);
  });
});
