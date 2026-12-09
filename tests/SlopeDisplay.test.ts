import { describe, expect, it } from 'vitest';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { DifficultyFactor } from '@shared/model/DifficultyFactor';
import { DifficultyGrade } from '@shared/model/DifficultyGrade';
import type { DifficultyExplanation } from '@shared/model/DifficultyExplanation';
import { GradeBand } from '@shared/model/GradeBand';
import type { RouteComparisonRow } from '@shared/model/RouteComparison';
import { RouteComparisonIssue } from '@shared/model/RouteComparisonIssue';
import { RouteComparisonMetric } from '@shared/model/RouteComparisonMetric';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { SacScale } from '@shared/model/SacScale';
import type { SlopeDistribution, SteepSection } from '@shared/model/SlopeAnalysis';
import { SlopeDirection } from '@shared/model/SlopeDirection';
import { LoadState } from '@renderer/model/LoadState';
import { SlopeSectionMode } from '@renderer/model/SlopeSectionMode';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { selectIsSlopeOverlayVisible, useSlopeAnalysisStore } from '@renderer/state/SlopeAnalysisStore';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import {
  SLOPE_NO_ELEVATION_MESSAGE,
  SLOPE_WAITING_MESSAGE,
  STEEP_NONE_MESSAGE,
  STEEP_TABLE_HEADERS,
  buildComparePlanOptions,
  buildComparisonRowDisplays,
  buildDistributionDisplay,
  buildSteepRowDisplays,
  describeComparisonIssue,
  describeDifficultyBasis,
  describeSteepSummary,
  reconcileSlopeSelection,
  resolveMapSteepSections,
  resolveSlopeSectionMode,
  roundSharesToPercents,
} from '@renderer/util/SlopeDisplay';

const createDistribution = (distances: [number, number][]): SlopeDistribution => {
  const bands = [GradeBand.GENTLE, GradeBand.MODERATE, GradeBand.STEEP, GradeBand.SEVERE];
  const totalDistance = distances.reduce((sum, [up, down]) => sum + up + down, 0);

  return {
    totalDistance,
    bands: bands.map((band, index) => {
      const [upDistance, downDistance] = distances[index] ?? [0, 0];

      return {
        band,
        upDistance,
        downDistance,
        distance: upDistance + downDistance,
        share: (upDistance + downDistance) / totalDistance,
      };
    }),
  };
};

const createSection = (overrides: Partial<SteepSection>): SteepSection => ({
  key: 62,
  startDistance: 1240,
  endDistance: 1300,
  length: 60,
  direction: SlopeDirection.UP,
  elevationChange: 18,
  averageGrade: 30,
  maxGrade: 34,
  path: [],
  ...overrides,
});

const createExplanation = (overrides: Partial<DifficultyExplanation>): DifficultyExplanation => ({
  effort: 12.4,
  distanceEffort: 8.2,
  ascentEffort: 4.2,
  effortGrade: DifficultyGrade.MODERATE,
  sacFloorGrade: null,
  grade: DifficultyGrade.MODERATE,
  decidedBy: DifficultyFactor.EFFORT,
  effortToNextGrade: 3.6,
  nextGrade: DifficultyGrade.HARD,
  ...overrides,
});

describe('경사 분포 표시 (F29-E)', () => {
  it('비율은 정수 % — 내림한 뒤 소수부가 큰 칸부터 1씩 더해 합 100 (동률은 앞쪽 구간 우선)', () => {
    expect(roundSharesToPercents([0.2, 0.5, 0.3, 0])).toEqual([20, 50, 30, 0]);
    expect(roundSharesToPercents([0.29, 0.71, 0, 0])).toEqual([29, 71, 0, 0]);
    expect(roundSharesToPercents([1 / 3, 1 / 3, 1 / 3, 0])).toEqual([34, 33, 33, 0]);
    expect(roundSharesToPercents([0.125, 0.125, 0.375, 0.375])).toEqual([13, 13, 37, 37]);
    expect(roundSharesToPercents([0.006, 0.994, 0, 0])).toEqual([1, 99, 0, 0]);
    expect(roundSharesToPercents([0.004, 0.335, 0.331, 0.33])).toEqual([0, 34, 33, 33]);
  });

  it('표 행: 구간 이름·범위·색, 오르막·내리막 거리, 비율', () => {
    const display = buildDistributionDisplay(
      createDistribution([
        [300, 100],
        [1200, 400],
        [500, 0],
        [0, 0],
      ]),
    );

    expect(display.rows).toEqual([
      {
        band: GradeBand.GENTLE,
        name: '완만',
        range: '< 8%',
        color: '#32A467',
        up: '300 m',
        down: '100 m',
        percent: 16,
        percentText: '16%',
      },
      {
        band: GradeBand.MODERATE,
        name: '보통',
        range: '8–15%',
        color: '#F0B726',
        up: '1.20 km',
        down: '400 m',
        percent: 64,
        percentText: '64%',
      },
      {
        band: GradeBand.STEEP,
        name: '가파름',
        range: '15–25%',
        color: '#EC9A3C',
        up: '500 m',
        down: '0 m',
        percent: 20,
        percentText: '20%',
      },
      {
        band: GradeBand.SEVERE,
        name: '급경사',
        range: '≥ 25%',
        color: '#E76A6E',
        up: '0 m',
        down: '0 m',
        percent: 0,
        percentText: '0%',
      },
    ]);
    expect(display.rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
  });

  it('막대의 스크린리더 설명에 구간별 비율이 들어간다', () => {
    const display = buildDistributionDisplay(
      createDistribution([
        [300, 100],
        [1200, 400],
        [500, 0],
        [0, 0],
      ]),
    );

    expect(display.ariaLabel).toBe('경사 분포: 완만 16%, 보통 64%, 가파름 20%, 급경사 0%');
  });
});

describe('급경사 구간 표시 (F29-E)', () => {
  it('요약 한 줄', () => {
    expect(describeSteepSummary({ count: 3, upLength: 240, downLength: 120 })).toBe(
      '급경사 3곳 · 오르막 240 m · 내리막 120 m',
    );
    expect(describeSteepSummary({ count: 0, upLength: 0, downLength: 0 })).toBe(STEEP_NONE_MESSAGE);
    expect(STEEP_NONE_MESSAGE).toBe('급경사(25% 이상) 구간이 없습니다.');
  });

  it('표 행: 위치 · 방향 · 길이 · 구간 경사 · 고도 변화, 고른 행 표시', () => {
    const rows = buildSteepRowDisplays(
      [
        createSection({}),
        createSection({
          key: 120,
          startDistance: 2400,
          length: 420,
          direction: SlopeDirection.DOWN,
          elevationChange: -126,
          averageGrade: -30,
          maxGrade: 41.26,
        }),
      ],
      120,
    );

    expect(rows).toEqual([
      {
        key: 62,
        pointLabel: '1.24 km 지점',
        direction: '오르막',
        length: '60 m',
        averageGrade: '+30.0%',
        maxGradeTitle: '최대 경사(차트 기준) 34.0%',
        elevationChange: '+18 m',
        isSelected: false,
        ariaLabel:
          '1.24 km 지점 오르막: 길이 60 m, 구간 경사 +30.0%, 최대 경사(차트 기준) 34.0%, 고도 변화 +18 m',
      },
      {
        key: 120,
        pointLabel: '2.40 km 지점',
        direction: '내리막',
        length: '420 m',
        averageGrade: '−30.0%',
        maxGradeTitle: '최대 경사(차트 기준) 41.3%',
        elevationChange: '−126 m',
        isSelected: true,
        ariaLabel:
          '2.40 km 지점 내리막: 길이 420 m, 구간 경사 −30.0%, 최대 경사(차트 기준) 41.3%, 고도 변화 −126 m',
      },
    ]);
  });

  it('표 머리글: 평균 경사가 아니라 구간 경사(고도 변화 ÷ 길이)', () => {
    expect(STEEP_TABLE_HEADERS.averageGrade).toBe('구간 경사');
  });

  it('고도 변화가 표시상 0이면 부호 없이 "0 m"', () => {
    expect(buildSteepRowDisplays([createSection({ elevationChange: 0.3 })], null)[0]?.elevationChange).toBe(
      '0 m',
    );
  });
});

describe('난이도 근거 문장 (F29-E)', () => {
  it('부담 지수 식과 다음 등급까지 — 등산로 등급이 없으면 그 줄은 없다', () => {
    expect(describeDifficultyBasis(createExplanation({}), undefined)).toEqual({
      effort: '부담 지수 12.4 = 거리 8.2 + 상승 4.2 → 보통',
      sacScale: null,
      decision: '거리·상승만으로 보통입니다.',
      next: '부담 지수 3.6 더하면 어려움',
    });
  });

  it('표시한 거리·상승 몫의 합이 표시한 부담 지수와 다르면 "≈"', () => {
    expect(
      describeDifficultyBasis(
        createExplanation({ effort: 12.5, distanceEffort: 8.25, ascentEffort: 4.25 }),
        undefined,
      ).effort,
    ).toBe('부담 지수 12.5 ≈ 거리 8.3 + 상승 4.3 → 보통');
  });

  it('다음 등급까지는 0.1 단위로 올림한다 ("0.0 더하면"이 나오지 않게, 부동소수 오차는 무시)', () => {
    expect(describeDifficultyBasis(createExplanation({ effortToNextGrade: 0.01 }), undefined).next).toBe(
      '부담 지수 0.1 더하면 어려움',
    );
    expect(
      describeDifficultyBasis(createExplanation({ effortToNextGrade: 3.6000000000000014 }), undefined).next,
    ).toBe('부담 지수 3.6 더하면 어려움');
    expect(describeDifficultyBasis(createExplanation({ effortToNextGrade: 3.61 }), undefined).next).toBe(
      '부담 지수 3.7 더하면 어려움',
    );
  });

  it('등산로 등급 때문에 올라간 등급', () => {
    const basis = describeDifficultyBasis(
      createExplanation({
        effort: 3,
        distanceEffort: 2,
        ascentEffort: 1,
        effortGrade: DifficultyGrade.EASY,
        sacFloorGrade: DifficultyGrade.HARD,
        grade: DifficultyGrade.HARD,
        decidedBy: DifficultyFactor.SAC_SCALE,
        effortToNextGrade: 25,
        nextGrade: DifficultyGrade.EXPERT,
      }),
      SacScale.DEMANDING_MOUNTAIN_HIKING,
    );

    expect(basis).toEqual({
      effort: '부담 지수 3.0 = 거리 2.0 + 상승 1.0 → 쉬움',
      sacScale: '등산로 등급 T3 → 어려움 이상',
      decision: '등산로 등급 때문에 어려움입니다.',
      next: '부담 지수 25.0 더하면 전문가',
    });
  });

  it('둘이 같으면 모두 같은 등급이라고 말하고, 최고 등급이면 다음 등급 줄이 없다', () => {
    expect(
      describeDifficultyBasis(
        createExplanation({
          sacFloorGrade: DifficultyGrade.MODERATE,
          decidedBy: DifficultyFactor.BOTH,
        }),
        SacScale.MOUNTAIN_HIKING,
      ).decision,
    ).toBe('거리·상승과 등산로 등급이 모두 보통입니다.');
    expect(
      describeDifficultyBasis(
        createExplanation({ grade: DifficultyGrade.EXPERT, effortToNextGrade: null, nextGrade: null }),
        undefined,
      ).next,
    ).toBeNull();
  });
});

describe('경로 비교 표시 (F29-E)', () => {
  const row = (metric: RouteComparisonMetric, current: number, other: number): RouteComparisonRow => ({
    metric,
    current,
    other,
    difference: current - other,
  });

  it('항목 이름·값·차이(부호·단위, 경사 차이는 %p), 0이면 "—"', () => {
    expect(
      buildComparisonRowDisplays([
        row(RouteComparisonMetric.DISTANCE, 8200, 9400),
        row(RouteComparisonMetric.ASCENT, 820, 700),
        row(RouteComparisonMetric.DESCENT, 820, 820),
        row(RouteComparisonMetric.MAX_ELEVATION, 1915, 1708.4),
        row(RouteComparisonMetric.AVERAGE_GRADE, 14.25, 11),
        row(RouteComparisonMetric.MAX_GRADE, 31, 38),
        row(RouteComparisonMetric.DURATION, 4 * 3600 + 25 * 60, 3 * 3600 + 50 * 60),
        row(RouteComparisonMetric.EFFORT, 16.4, 16.4),
        row(RouteComparisonMetric.STEEP_DISTANCE, 240, 360),
      ]),
    ).toEqual([
      {
        metric: RouteComparisonMetric.DISTANCE,
        label: '거리',
        current: '8.20 km',
        other: '9.40 km',
        difference: '−1.20 km',
      },
      {
        metric: RouteComparisonMetric.ASCENT,
        label: '누적 상승',
        current: '820 m',
        other: '700 m',
        difference: '+120 m',
      },
      {
        metric: RouteComparisonMetric.DESCENT,
        label: '누적 하강',
        current: '820 m',
        other: '820 m',
        difference: '—',
      },
      {
        metric: RouteComparisonMetric.MAX_ELEVATION,
        label: '최고 고도',
        current: '1,915 m',
        other: '1,708 m',
        difference: '+207 m',
      },
      {
        metric: RouteComparisonMetric.AVERAGE_GRADE,
        label: '평균 경사',
        current: '14.3%',
        other: '11.0%',
        difference: '+3.3%p',
      },
      {
        metric: RouteComparisonMetric.MAX_GRADE,
        label: '최대 경사',
        current: '31.0%',
        other: '38.0%',
        difference: '−7.0%p',
      },
      {
        metric: RouteComparisonMetric.DURATION,
        label: '예상 시간',
        current: '4h 25m',
        other: '3h 50m',
        difference: '+35m',
      },
      {
        metric: RouteComparisonMetric.EFFORT,
        label: '부담 지수',
        current: '16.4',
        other: '16.4',
        difference: '—',
      },
      {
        metric: RouteComparisonMetric.STEEP_DISTANCE,
        label: '급경사 거리',
        current: '240 m',
        other: '360 m',
        difference: '−120 m',
      },
    ]);
  });

  it('경사 차이가 표시상 0이면 "—"', () => {
    expect(buildComparisonRowDisplays([row(RouteComparisonMetric.MAX_GRADE, 38, 38.02)])[0]?.difference).toBe(
      '—',
    );
  });

  it('비교할 수 없는 까닭 문구 — 경로가 짧을 때와 고도가 없을 때를 구분한다', () => {
    expect(describeComparisonIssue(RouteComparisonIssue.SHORT_PATH)).toBe(
      '이 계획은 경로가 짧아 비교할 수 없습니다.',
    );
    expect(describeComparisonIssue(RouteComparisonIssue.NO_ELEVATION)).toBe(
      '이 계획은 고도 정보가 없어 비교할 수 없습니다.',
    );
  });

  it('비교할 계획 목록은 지금 계획을 뺀다', () => {
    const plan = (id: string, name: string): RoutePlan => ({ id, name }) as RoutePlan;

    expect(
      buildComparePlanOptions([plan('a', '북한산 A'), plan('b', '북한산 B'), plan('c', '도봉산')], 'b'),
    ).toEqual([
      { id: 'a', name: '북한산 A' },
      { id: 'c', name: '도봉산' },
    ]);
    expect(buildComparePlanOptions([plan('a', '북한산 A')], null)).toEqual([{ id: 'a', name: '북한산 A' }]);
    expect(buildComparePlanOptions([plan('a', '북한산 A')], 'a')).toEqual([]);
  });
});

describe('경사 분석 섹션 표시 방식 (F29-E)', () => {
  const base = {
    hasRoute: true,
    isAvailable: true,
    analysisState: LoadState.READY,
    hasElevationFailed: false,
  };

  it('경로 없음 → 숨김, 잠김 → 잠금 뷰', () => {
    expect(resolveSlopeSectionMode({ ...base, hasRoute: false })).toBe(SlopeSectionMode.HIDDEN);
    expect(resolveSlopeSectionMode({ ...base, hasRoute: false, isAvailable: false })).toBe(
      SlopeSectionMode.HIDDEN,
    );
    expect(resolveSlopeSectionMode({ ...base, isAvailable: false })).toBe(SlopeSectionMode.LOCKED);
  });

  it('경로 분석이 READY가 아니면 기다림, 고도를 받지 못했으면 분석 불가, 아니면 READY', () => {
    expect(resolveSlopeSectionMode({ ...base, analysisState: LoadState.LOADING })).toBe(
      SlopeSectionMode.WAITING,
    );
    expect(
      resolveSlopeSectionMode({ ...base, analysisState: LoadState.LOADING, hasElevationFailed: true }),
    ).toBe(SlopeSectionMode.WAITING);
    expect(resolveSlopeSectionMode({ ...base, hasElevationFailed: true })).toBe(
      SlopeSectionMode.NO_ELEVATION,
    );
    expect(resolveSlopeSectionMode(base)).toBe(SlopeSectionMode.READY);
  });

  it('안내 문구', () => {
    expect(SLOPE_WAITING_MESSAGE).toBe('고도 분석이 끝나면 경사를 분석합니다.');
    expect(SLOPE_NO_ELEVATION_MESSAGE).toBe('고도를 받지 못해 경사를 분석할 수 없습니다.');
  });
});

describe('Plus 잠금 문구 (F29-F)', () => {
  it('라벨·잠금 설명·Plus 요약 문구에 들어간다', () => {
    expect(PaidFeature.SLOPE_ANALYSIS).toBe('SLOPE_ANALYSIS');
    expect(PAID_FEATURE_LABELS[PaidFeature.SLOPE_ANALYSIS]).toBe('경사·난이도 분석');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.SLOPE_ANALYSIS]).toContain('Trail Studio Plus');
    expect(PLUS_SUMMARY_MESSAGE).toContain('경사·난이도 분석');
  });
});

describe('경사 분석 화면 상태 정리 (F29-E)', () => {
  const sectionA = createSection({ key: 3 });
  const sectionB = createSection({ key: 10 });
  const options = [{ id: 'a', name: '북한산 A' }];

  it('지도에 그릴 급경사 구간은 READY일 때만 (잠김·기다림·고도 없음이면 없음)', () => {
    const sections = [sectionA];

    expect(resolveMapSteepSections(SlopeSectionMode.READY, sections)).toBe(sections);
    expect(resolveMapSteepSections(SlopeSectionMode.LOCKED, sections)).toBeNull();
    expect(resolveMapSteepSections(SlopeSectionMode.WAITING, sections)).toBeNull();
    expect(resolveMapSteepSections(SlopeSectionMode.NO_ELEVATION, sections)).toBeNull();
    expect(resolveMapSteepSections(SlopeSectionMode.HIDDEN, sections)).toBeNull();
  });

  it('고른 구간은 지금 구간 목록에 있을 때만, 비교 계획은 목록에 있을 때만 남는다', () => {
    const base = { mode: SlopeSectionMode.READY, sections: [sectionA, sectionB], planOptions: options };

    expect(reconcileSlopeSelection({ ...base, selectedKey: 10, comparePlanId: 'a' })).toEqual({
      selectedKey: 10,
      comparePlanId: 'a',
    });
    expect(reconcileSlopeSelection({ ...base, selectedKey: 7, comparePlanId: 'gone' })).toEqual({
      selectedKey: null,
      comparePlanId: null,
    });
  });

  it('잠기거나 경로가 없으면 고른 구간·비교 계획을 모두 지운다', () => {
    for (const mode of [SlopeSectionMode.LOCKED, SlopeSectionMode.HIDDEN]) {
      expect(
        reconcileSlopeSelection({
          mode,
          sections: [sectionA],
          planOptions: options,
          selectedKey: 3,
          comparePlanId: 'a',
        }),
      ).toEqual({ selectedKey: null, comparePlanId: null });
    }
  });

  it('지도용 구간 목록이 새로 계산되면(배열이 바뀌면) 고른 구간을 푼다 — 같은 배열이면 유지', () => {
    const first = [sectionA];

    useSlopeAnalysisStore.getState().reset();
    useSlopeAnalysisStore.getState().showSections(first);
    useSlopeAnalysisStore.getState().setSelectedKey(3);
    useSlopeAnalysisStore.getState().showSections(first);

    expect(useSlopeAnalysisStore.getState().selectedKey).toBe(3);
    expect(selectIsSlopeOverlayVisible(useSlopeAnalysisStore.getState())).toBe(true);

    useSlopeAnalysisStore.getState().showSections([sectionA]);

    expect(useSlopeAnalysisStore.getState().selectedKey).toBeNull();

    useSlopeAnalysisStore.getState().setSelectedKey(3);
    useSlopeAnalysisStore.getState().showSections(null);

    expect(useSlopeAnalysisStore.getState().selectedKey).toBeNull();
    expect(selectIsSlopeOverlayVisible(useSlopeAnalysisStore.getState())).toBe(false);
  });
});
