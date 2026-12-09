import { describe, expect, it } from 'vitest';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import { formatDateTime, formatDuration } from '@renderer/util/Format';
import { computePathBounds, summarizePlanDetail } from '@mobile/util/MobilePlanDetail';

const createPath = (elevations: number[]): ElevatedPoint[] =>
  elevations.map((elevation, index) => ({ lat: 37.6 + index * 0.01, lng: 126.98, elevation }));

/** 로컬 시각 07:00 출발 (실행 환경 시간대와 무관하게) */
const DEPARTURE = new Date(2026, 11, 12, 7, 0);

const createPlan = (overrides: Partial<RoutePlan> = {}): RoutePlan => ({
  id: 'plan-1',
  name: '북한산 백운대 코스',
  mountain: {
    id: 'bukhansan',
    name: '북한산',
    elevation: 836,
    region: '서울',
    summit: { lat: 37.6586, lng: 126.978 },
  },
  waypoints: [],
  path: createPath([100, 400, 720, 500]),
  departure: DEPARTURE.toISOString(),
  memo: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
  ...overrides,
});

describe('summarizePlanDetail (모바일 계획 상세 통계)', () => {
  it('거리·오르막·내리막·예상 시간·출발·도착 예상을 데스크탑과 같은 계산으로 만든다', () => {
    const plan = createPlan();
    const stats = computeRouteStats(
      buildProfile(
        plan.path,
        plan.path.map((point) => point.elevation),
      ),
    );
    const summary = summarizePlanDetail(plan);

    expect(summary.distanceText).toBe('3.34 km');
    expect(summary.ascentText).toBe('+620 m');
    expect(summary.descentText).toBe('−220 m');
    expect(summary.durationText).toBe(formatDuration(stats.durationSeconds));
    expect(summary.departureText).toBe('12.12 (토) 07:00');
    expect(summary.arrivalText).toBe(
      formatDateTime(new Date(DEPARTURE.getTime() + stats.durationSeconds * 1000)),
    );
  });

  it('경로가 없으면 통계는 "—", 출발 일시는 그대로', () => {
    const summary = summarizePlanDetail(createPlan({ path: [] }));

    expect(summary).toEqual({
      distanceText: '—',
      ascentText: '—',
      descentText: '—',
      durationText: '—',
      departureText: '12.12 (토) 07:00',
      arrivalText: '—',
    });
  });

  it('출발 일시를 해석할 수 없으면 출발·도착 예상이 "—"', () => {
    const summary = summarizePlanDetail(createPlan({ departure: 'not-a-date' }));

    expect(summary.departureText).toBe('—');
    expect(summary.arrivalText).toBe('—');
    expect(summary.distanceText).toBe('3.34 km');
  });
});

describe('computePathBounds (지도 맞춤 경계)', () => {
  it('경로 전체를 담는 [[서, 남], [동, 북]]', () => {
    const path: ElevatedPoint[] = [
      { lat: 37.6, lng: 126.98, elevation: 0 },
      { lat: 37.7, lng: 126.9, elevation: 0 },
      { lat: 37.65, lng: 127.05, elevation: 0 },
    ];

    expect(computePathBounds(path)).toEqual([
      [126.9, 37.6],
      [127.05, 37.7],
    ]);
  });

  it('유효한 좌표가 없으면 null, 숫자가 아닌 좌표는 건너뛴다', () => {
    expect(computePathBounds([])).toBeNull();
    expect(computePathBounds([{ lat: Number.NaN, lng: 127, elevation: 0 }])).toBeNull();
    expect(
      computePathBounds([
        { lat: Number.NaN, lng: 127, elevation: 0 },
        { lat: 37.6, lng: 126.98, elevation: 0 },
      ]),
    ).toEqual([
      [126.98, 37.6],
      [126.98, 37.6],
    ]);
  });
});
