import { describe, expect, it } from 'vitest';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { summarizePlanForList } from '@mobile/util/MobilePlanSummary';
import { computePlanStats } from '@mobile/util/MobileRouteStats';

/** 위도 1도 ≈ 111.195 km (GeoMath 지구 반지름 기준) — 0.01도 간격 점은 약 1.11 km */
const createPath = (elevations: number[]): ElevatedPoint[] =>
  elevations.map((elevation, index) => ({ lat: 37.6 + index * 0.01, lng: 126.98, elevation }));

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
  departure: '2026-12-08T07:00:00.000Z',
  memo: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  // 로컬 시각 기준 12월 7일 (실행 환경의 시간대와 무관하게)
  updatedAt: new Date(2026, 11, 7, 9, 30).toISOString(),
  ...overrides,
});

/** 수정일 연도 생략 기준 (로컬 시각 2026-12-07) */
const NOW = new Date(2026, 11, 7, 12, 0);

describe('summarizePlanForList (모바일 계획 목록 행)', () => {
  it('이름·산 이름·거리 · 오르막·수정일을 만든다', () => {
    expect(summarizePlanForList(createPlan(), NOW)).toEqual({
      title: '북한산 백운대 코스',
      mountainName: '북한산',
      statsText: '3.34 km · ↑ 620 m',
      updatedText: '12월 7일 수정',
    });
  });

  it('10 km 이상은 소수 첫째 자리, 1 km 미만은 m', () => {
    const long = createPlan({ path: createPath([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) });
    const short = createPlan({
      path: [
        { lat: 37.6, lng: 126.98, elevation: 100 },
        { lat: 37.603, lng: 126.98, elevation: 150 },
      ],
    });

    expect(summarizePlanForList(long).statsText).toBe('11.1 km · ↑ 0 m');
    expect(summarizePlanForList(short).statsText).toBe('334 m · ↑ 50 m');
  });

  it('오르막은 천 단위 쉼표', () => {
    const plan = createPlan({ path: createPath([0, 1500]) });

    expect(summarizePlanForList(plan).statsText).toBe('1.11 km · ↑ 1,500 m');
  });

  it('경로가 비었거나 한 점뿐이거나 좌표·고도가 숫자가 아니면 "경로 없음"', () => {
    const invalidPaths: ElevatedPoint[][] = [
      [],
      createPath([100]),
      [
        { lat: Number.NaN, lng: 126.98, elevation: 0 },
        { lat: 37.61, lng: 126.98, elevation: 0 },
      ],
      [
        { lat: 37.6, lng: 126.98, elevation: Number.POSITIVE_INFINITY },
        { lat: 37.61, lng: 126.98, elevation: 0 },
      ],
    ];

    for (const path of invalidPaths) {
      expect(summarizePlanForList(createPlan({ path })).statsText).toBe('경로 없음');
    }
  });

  it('수정일이 올해가 아니면 연도를 붙인다', () => {
    const lastYear = createPlan({ updatedAt: new Date(2025, 11, 7, 9, 30).toISOString() });
    const nextYear = createPlan({ updatedAt: new Date(2027, 0, 2, 9, 30).toISOString() });

    expect(summarizePlanForList(lastYear, NOW).updatedText).toBe('2025년 12월 7일 수정');
    expect(summarizePlanForList(nextYear, NOW).updatedText).toBe('2027년 1월 2일 수정');
  });

  it('올해 1월 1일 수정이면 연도를 생략한다 (기기 시간대 기준)', () => {
    const newYear = createPlan({ updatedAt: new Date(2026, 0, 1, 0, 30).toISOString() });

    expect(summarizePlanForList(newYear, NOW).updatedText).toBe('1월 1일 수정');
  });

  it('수정일을 해석할 수 없으면 빈 문구', () => {
    expect(summarizePlanForList(createPlan({ updatedAt: 'not a date' }), NOW).updatedText).toBe('');
  });
});

describe('computePlanStats (모바일 경로 통계 공용)', () => {
  it('유효한 경로면 RouteStats, 점이 모자라거나 숫자가 아니면 null', () => {
    const stats = computePlanStats(createPath([100, 400, 720, 500]));

    expect(stats?.ascent).toBe(620);
    expect(stats?.descent).toBe(220);
    expect(computePlanStats(createPath([100]))).toBeNull();
    expect(
      computePlanStats([
        { lat: 37.6, lng: Number.NaN, elevation: 0 },
        { lat: 37.61, lng: 126.98, elevation: 0 },
      ]),
    ).toBeNull();
  });
});
