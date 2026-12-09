import { DifficultyFactor } from '@shared/model/DifficultyFactor';
import type { DifficultyExplanation } from '@shared/model/DifficultyExplanation';
import { GradeBand } from '@shared/model/GradeBand';
import type { RouteComparisonRow } from '@shared/model/RouteComparison';
import { RouteComparisonIssue } from '@shared/model/RouteComparisonIssue';
import { RouteComparisonMetric } from '@shared/model/RouteComparisonMetric';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { SacScale } from '@shared/model/SacScale';
import type { SlopeDistribution, SteepSection, SteepSectionSummary } from '@shared/model/SlopeAnalysis';
import { SlopeDirection } from '@shared/model/SlopeDirection';
import { DIFFICULTY_META, GRADE_BAND_META, SAC_SCALE_META } from '@renderer/data/ObjectCatalog';
import { LoadState } from '@renderer/model/LoadState';
import { SlopeSectionMode } from '@renderer/model/SlopeSectionMode';
import {
  formatCheckpointLabel,
  formatDistance,
  formatDuration,
  formatElevation,
  formatSignedGrade,
} from './Format';

/** 경사·난이도 정밀 분석(F29) 화면 문구 — 뷰·훅이 여기서만 가져다 쓴다 */

/** 섹션 제목 */
export const SLOPE_SECTION_TITLE = '경사 분석';
/** 경로 분석(고도)이 끝나기 전 */
export const SLOPE_WAITING_MESSAGE = '고도 분석이 끝나면 경사를 분석합니다.';
/** 고도를 받지 못했을 때 */
export const SLOPE_NO_ELEVATION_MESSAGE = '고도를 받지 못해 경사를 분석할 수 없습니다.';
/** 하위 제목 */
export const SLOPE_DISTRIBUTION_TITLE = '경사 분포';
export const STEEP_SECTIONS_TITLE = '급경사 구간';
export const DIFFICULTY_BASIS_TITLE = '난이도 근거';
export const ROUTE_COMPARISON_TITLE = '경로 비교';
/** 급경사 구간이 없을 때 */
export const STEEP_NONE_MESSAGE = '급경사(25% 이상) 구간이 없습니다.';
/** 비교 선택 상자 */
export const COMPARE_SELECT_LABEL = '비교할 계획';
export const COMPARE_NONE_OPTION_TEXT = '선택 안 함';
/** 저장한 다른 계획이 없을 때 */
export const COMPARE_NO_PLAN_MESSAGE = '저장한 다른 계획이 없습니다.';
/** 고른 계획을 비교할 수 없을 때 (까닭별) */
const COMPARISON_ISSUE_MESSAGES: Record<RouteComparisonIssue, string> = {
  [RouteComparisonIssue.SHORT_PATH]: '이 계획은 경로가 짧아 비교할 수 없습니다.',
  [RouteComparisonIssue.NO_ELEVATION]: '이 계획은 고도 정보가 없어 비교할 수 없습니다.',
};

/** 분포 표 머리글 */
export const DISTRIBUTION_TABLE_HEADERS = {
  band: '구간',
  up: '오르막',
  down: '내리막',
  share: '비율',
};
/**
 * 급경사 표 머리글. "구간 경사"는 구간 순경사(고도 변화 ÷ 길이)로, 비교 표의 평균 경사(RouteStats — 20 m 조각 절대 경사의 거리 가중 평균)와 다르다
 */
export const STEEP_TABLE_HEADERS = {
  point: '위치',
  direction: '방향',
  length: '길이',
  averageGrade: '구간 경사',
  elevationChange: '고도 변화',
};
/** 비교 표 머리글 */
export const COMPARISON_TABLE_HEADERS = {
  metric: '항목',
  current: '현재',
  other: '비교',
  difference: '차이',
};

const EMPTY_TEXT = '—';
const MINUS_SIGN = '−';
const PERCENT_TOTAL = 100;
/** 부동소수 오차 (예: 0.29 × 100 = 28.999…) 를 내림·올림 전에 흡수한다 */
const ROUNDING_EPSILON = 1e-9;
/** 부담 지수 표시 자릿수 (소수 1자리) */
const EFFORT_SCALE = 10;
/** 급경사 표 최대 경사 설명 머리 — 차트와 같은 창 경사라 구간 경사와 정의가 다르다 */
const STEEP_MAX_GRADE_LABEL = '최대 경사(차트 기준)';

/** 구간 이름 (범위는 GRADE_BAND_META.label) */
const GRADE_BAND_NAMES: Record<GradeBand, string> = {
  [GradeBand.GENTLE]: '완만',
  [GradeBand.MODERATE]: '보통',
  [GradeBand.STEEP]: '가파름',
  [GradeBand.SEVERE]: '급경사',
};

const DIRECTION_LABELS: Record<SlopeDirection, string> = {
  [SlopeDirection.UP]: '오르막',
  [SlopeDirection.DOWN]: '내리막',
};

const formatGrade = (percent: number): string => `${percent.toFixed(1)}%`;

const formatGradePoint = (percent: number): string => `${percent.toFixed(1)}%p`;

const roundEffort = (effort: number): number => Math.round(effort * EFFORT_SCALE) / EFFORT_SCALE;

const formatEffort = (effort: number): string => roundEffort(effort).toFixed(1);

/** 0.1 단위 올림 — 부동소수 오차(3.6000…01)는 올리지 않는다 */
const ceilEffort = (effort: number): number =>
  Math.ceil(effort * EFFORT_SCALE - ROUNDING_EPSILON) / EFFORT_SCALE;

/** 부호 붙은 값: 표시 값이 0이면 zeroText, 아니면 "+"·"−"를 붙인다 */
const formatSignedValue = (value: number, format: (value: number) => string, zeroText: string): string => {
  const text = format(Math.abs(value));

  if (text === format(0)) {
    return zeroText;
  }

  return `${value > 0 ? '+' : MINUS_SIGN}${text}`;
};

interface SlopeSectionModeInput {
  hasRoute: boolean;
  isAvailable: boolean;
  /** 경로 분석 상태 */
  analysisState: LoadState;
  hasElevationFailed: boolean;
}

/** 섹션 표시 방식 (F29-E): 경로 없음은 숨김, 잠김은 잠금 뷰, 경로 분석 중은 기다림, 고도 실패는 분석 불가 */
export const resolveSlopeSectionMode = ({
  hasRoute,
  isAvailable,
  analysisState,
  hasElevationFailed,
}: SlopeSectionModeInput): SlopeSectionMode => {
  if (!hasRoute) {
    return SlopeSectionMode.HIDDEN;
  }

  if (!isAvailable) {
    return SlopeSectionMode.LOCKED;
  }

  if (analysisState !== LoadState.READY) {
    return SlopeSectionMode.WAITING;
  }

  return hasElevationFailed ? SlopeSectionMode.NO_ELEVATION : SlopeSectionMode.READY;
};

/**
 * 비율(0–1)을 정수 %로 (최대 나머지 방식): 내림한 뒤 합이 100이 될 때까지 소수부가 큰 칸부터 1씩 더한다.
 * 소수부가 같으면 앞쪽(구간 순서) 칸이 먼저다
 */
export const roundSharesToPercents = (shares: readonly number[]): number[] => {
  const scaled = shares.map((share) => share * PERCENT_TOTAL);
  const percents = scaled.map((value) => Math.floor(value + ROUNDING_EPSILON));
  const remaining = PERCENT_TOTAL - percents.reduce((sum, percent) => sum + percent, 0);
  const order = scaled
    .map((value, index) => ({ index, fraction: value - (percents[index] ?? 0) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  order.slice(0, Math.max(0, remaining)).forEach(({ index }) => {
    percents[index] = (percents[index] ?? 0) + 1;
  });

  return percents;
};

/** 분포 표 한 줄 */
export interface DistributionRowDisplay {
  band: GradeBand;
  name: string;
  range: string;
  color: string;
  up: string;
  down: string;
  /** 정수 % (막대 폭) */
  percent: number;
  percentText: string;
}

export interface DistributionDisplay {
  rows: DistributionRowDisplay[];
  /** 막대의 스크린리더 설명 */
  ariaLabel: string;
}

/** 분포 막대·표 표시 값 */
export const buildDistributionDisplay = (distribution: SlopeDistribution): DistributionDisplay => {
  const percents = roundSharesToPercents(distribution.bands.map((band) => band.share));
  const rows = distribution.bands.map((band, index): DistributionRowDisplay => {
    const percent = percents[index] ?? 0;

    return {
      band: band.band,
      name: GRADE_BAND_NAMES[band.band],
      range: GRADE_BAND_META[band.band].label,
      color: GRADE_BAND_META[band.band].color,
      up: formatDistance(band.upDistance),
      down: formatDistance(band.downDistance),
      percent,
      percentText: `${percent}%`,
    };
  });

  return {
    rows,
    ariaLabel: `${SLOPE_DISTRIBUTION_TITLE}: ${rows.map((row) => `${row.name} ${row.percentText}`).join(', ')}`,
  };
};

/** 급경사 요약 한 줄: "급경사 3곳 · 오르막 240 m · 내리막 120 m" (없으면 안내 문구) */
export const describeSteepSummary = (summary: SteepSectionSummary): string =>
  summary.count === 0
    ? STEEP_NONE_MESSAGE
    : `급경사 ${summary.count}곳 · 오르막 ${formatDistance(summary.upLength)} · 내리막 ${formatDistance(summary.downLength)}`;

/** 급경사 표 한 줄 */
export interface SteepRowDisplay {
  key: number;
  /** "1.24 km 지점" */
  pointLabel: string;
  direction: string;
  length: string;
  /** 구간 경사 (구간 순경사: 고도 변화 ÷ 길이) */
  averageGrade: string;
  /** 구간 경사 칸 설명: "최대 경사(차트 기준) 34.0%" */
  maxGradeTitle: string;
  elevationChange: string;
  isSelected: boolean;
  /** 위치 버튼의 스크린리더 설명 */
  ariaLabel: string;
}

/** 급경사 표 행 표시 값 */
export const buildSteepRowDisplays = (
  sections: readonly SteepSection[],
  selectedKey: number | null,
): SteepRowDisplay[] =>
  sections.map((section) => {
    const pointLabel = formatCheckpointLabel(section.startDistance);
    const direction = DIRECTION_LABELS[section.direction];
    const length = formatDistance(section.length);
    const averageGrade = formatSignedGrade(section.averageGrade);
    const maxGrade = formatGrade(section.maxGrade);
    const elevationChange = formatSignedValue(section.elevationChange, formatElevation, formatElevation(0));

    return {
      key: section.key,
      pointLabel,
      direction,
      length,
      averageGrade,
      maxGradeTitle: `${STEEP_MAX_GRADE_LABEL} ${maxGrade}`,
      elevationChange,
      isSelected: section.key === selectedKey,
      ariaLabel: `${pointLabel} ${direction}: 길이 ${length}, ${STEEP_TABLE_HEADERS.averageGrade} ${averageGrade}, ${STEEP_MAX_GRADE_LABEL} ${maxGrade}, 고도 변화 ${elevationChange}`,
    };
  });

/** 난이도 근거 문장 */
export interface DifficultyBasisDisplay {
  /** "부담 지수 12.4 = 거리 8.2 + 상승 4.2 → 보통" (표시한 두 몫의 합이 표시한 부담 지수와 다르면 "≈") */
  effort: string;
  /** "등산로 등급 T3 → 어려움 이상" (등산로 등급이 없으면 null) */
  sacScale: string | null;
  /** 결정 요인 한 줄 */
  decision: string;
  /** "부담 지수 3.6 더하면 어려움" (최고 등급이면 null) */
  next: string | null;
}

const describeDecision = (explanation: DifficultyExplanation): string => {
  const grade = DIFFICULTY_META[explanation.grade].label;

  switch (explanation.decidedBy) {
    case DifficultyFactor.SAC_SCALE:
      return `등산로 등급 때문에 ${grade}입니다.`;
    case DifficultyFactor.BOTH:
      return `거리·상승과 등산로 등급이 모두 ${grade}입니다.`;
    case DifficultyFactor.EFFORT:
    default:
      return `거리·상승만으로 ${grade}입니다.`;
  }
};

/** 표시 값(소수 1자리)끼리 식이 맞으면 "=", 반올림 때문에 어긋나면 "≈" */
const resolveEffortRelation = (effort: number, distanceEffort: number, ascentEffort: number): string => {
  const toTenths = (value: number): number => Math.round(value * EFFORT_SCALE);

  return toTenths(distanceEffort) + toTenths(ascentEffort) === toTenths(effort) ? '=' : '≈';
};

/**
 * 난이도 근거 문장 (F29-E). maxSacScale은 경로의 가장 높은 등산로 등급.
 * 다음 등급까지는 0.1 단위로 올림해 "0.0 더하면"이 나오지 않게 한다
 */
export const describeDifficultyBasis = (
  explanation: DifficultyExplanation,
  maxSacScale: SacScale | undefined,
): DifficultyBasisDisplay => {
  const { effort, distanceEffort, ascentEffort, effortGrade, sacFloorGrade, effortToNextGrade, nextGrade } =
    explanation;
  const sacCode = maxSacScale === undefined ? null : SAC_SCALE_META[maxSacScale].code;

  return {
    effort: `부담 지수 ${formatEffort(effort)} ${resolveEffortRelation(effort, distanceEffort, ascentEffort)} 거리 ${formatEffort(distanceEffort)} + 상승 ${formatEffort(ascentEffort)} → ${DIFFICULTY_META[effortGrade].label}`,
    sacScale:
      sacFloorGrade === null || sacCode === null
        ? null
        : `등산로 등급 ${sacCode} → ${DIFFICULTY_META[sacFloorGrade].label} 이상`,
    decision: describeDecision(explanation),
    next:
      effortToNextGrade === null || nextGrade === null
        ? null
        : `부담 지수 ${ceilEffort(effortToNextGrade).toFixed(1)} 더하면 ${DIFFICULTY_META[nextGrade].label}`,
  };
};

interface MetricFormat {
  label: string;
  /** 0 이상 값의 형식 */
  format: (value: number) => string;
  /** 차이의 형식 (없으면 format) — 경사 차이는 %p */
  differenceFormat?: (value: number) => string;
}

const METRIC_FORMATS: Record<RouteComparisonMetric, MetricFormat> = {
  [RouteComparisonMetric.DISTANCE]: { label: '거리', format: formatDistance },
  [RouteComparisonMetric.ASCENT]: { label: '누적 상승', format: formatElevation },
  [RouteComparisonMetric.DESCENT]: { label: '누적 하강', format: formatElevation },
  [RouteComparisonMetric.MAX_ELEVATION]: { label: '최고 고도', format: formatElevation },
  [RouteComparisonMetric.AVERAGE_GRADE]: {
    label: '평균 경사',
    format: formatGrade,
    differenceFormat: formatGradePoint,
  },
  [RouteComparisonMetric.MAX_GRADE]: {
    label: '최대 경사',
    format: formatGrade,
    differenceFormat: formatGradePoint,
  },
  [RouteComparisonMetric.DURATION]: { label: '예상 시간', format: formatDuration },
  [RouteComparisonMetric.EFFORT]: { label: '부담 지수', format: formatEffort },
  [RouteComparisonMetric.STEEP_DISTANCE]: { label: '급경사 거리', format: formatDistance },
};

/** 비교 표 한 줄 */
export interface ComparisonRowDisplay {
  metric: RouteComparisonMetric;
  label: string;
  current: string;
  other: string;
  difference: string;
}

/**
 * 비교 표 행 표시 값. 차이는 부호를 붙이고 표시 값이 0이면 "—".
 * 평균·최대 경사는 RouteStats 값(20 m 조각 기준, KPI와 같은 값)이다 — 급경사 표의 구간 경사·차트 기준 최대 경사와 정의가 다르다
 */
export const buildComparisonRowDisplays = (rows: readonly RouteComparisonRow[]): ComparisonRowDisplay[] =>
  rows.map((row) => {
    const { label, format, differenceFormat } = METRIC_FORMATS[row.metric];

    return {
      metric: row.metric,
      label,
      current: format(row.current),
      other: format(row.other),
      difference: formatSignedValue(row.difference, differenceFormat ?? format, EMPTY_TEXT),
    };
  });

/** 비교 선택 상자의 계획 항목 */
export interface ComparePlanOption {
  id: string;
  name: string;
}

/** 비교할 수 있는 저장 계획 (지금 계획 planId는 뺀다) */
export const buildComparePlanOptions = (
  plans: readonly RoutePlan[],
  planId: string | null,
): ComparePlanOption[] =>
  plans.filter((plan) => plan.id !== planId).map((plan) => ({ id: plan.id, name: plan.name }));

/** 비교할 수 없는 까닭 문구 */
export const describeComparisonIssue = (issue: RouteComparisonIssue): string =>
  COMPARISON_ISSUE_MESSAGES[issue];

/** 지도에 그릴 급경사 구간: 섹션이 READY일 때만 (잠김·기다림·고도 없음·숨김이면 null — 지도에서 지운다) */
export const resolveMapSteepSections = (
  mode: SlopeSectionMode,
  sections: SteepSection[],
): SteepSection[] | null => (mode === SlopeSectionMode.READY ? sections : null);

/** 화면 선택 상태 (고른 급경사 구간 key, 비교 계획 id) */
export interface SlopeSelection {
  selectedKey: number | null;
  comparePlanId: string | null;
}

interface SlopeSelectionInput extends SlopeSelection {
  mode: SlopeSectionMode;
  sections: readonly SteepSection[];
  planOptions: readonly ComparePlanOption[];
}

/**
 * 지금 화면에 맞는 선택만 남긴다: 잠김·경로 없음이면 모두 지우고,
 * 고른 구간은 지금 구간 목록에, 비교 계획은 지금 계획 목록에 있을 때만 남긴다
 */
export const reconcileSlopeSelection = ({
  mode,
  sections,
  planOptions,
  selectedKey,
  comparePlanId,
}: SlopeSelectionInput): SlopeSelection => {
  if (mode === SlopeSectionMode.LOCKED || mode === SlopeSectionMode.HIDDEN) {
    return { selectedKey: null, comparePlanId: null };
  }

  return {
    selectedKey: sections.some((section) => section.key === selectedKey) ? selectedKey : null,
    comparePlanId: planOptions.some((option) => option.id === comparePlanId) ? comparePlanId : null,
  };
};
