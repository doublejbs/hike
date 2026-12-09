import type { ChangeEvent, MouseEvent } from 'react';
import { useEffect, useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { SteepSection } from '@shared/model/SlopeAnalysis';
import { explainDifficulty } from '@shared/domain/route/DifficultyRater';
import { compareRoutes, findRouteComparisonIssue } from '@shared/domain/route/RouteComparison';
import {
  computeSlopeDistribution,
  findSteepSections,
  summarizeSteepSections,
} from '@shared/domain/route/SlopeAnalysis';
import { fitToPath } from '@renderer/map/CameraMoves';
import { SlopeSectionMode } from '@renderer/model/SlopeSectionMode';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSlopeAnalysisStore } from '@renderer/state/SlopeAnalysisStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import type {
  ComparisonRowDisplay,
  DifficultyBasisDisplay,
  DistributionDisplay,
  SteepRowDisplay,
} from '@renderer/util/SlopeDisplay';
import {
  SLOPE_NO_ELEVATION_MESSAGE,
  SLOPE_WAITING_MESSAGE,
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
} from '@renderer/util/SlopeDisplay';
import { isInsideButton } from '@renderer/util/SelectableTable';

const NO_SECTIONS: SteepSection[] = [];

const MODE_MESSAGES: Partial<Record<SlopeSectionMode, string>> = {
  [SlopeSectionMode.WAITING]: SLOPE_WAITING_MESSAGE,
  [SlopeSectionMode.NO_ELEVATION]: SLOPE_NO_ELEVATION_MESSAGE,
};

/**
 * 경로 탭 "경사 분석" 섹션 (F29-E): 경사 분포, 급경사 구간 표(고르면 지도 맞춤), 난이도 근거, 저장한 계획과의 비교.
 * 계산은 프로파일이 바뀔 때만 다시 한다. 섹션이 READY인 동안만 지도에 급경사 구간·비교 경로를 그리고(스토어에 알린다),
 * 구간 목록이 새로 계산되면 고른 구간을 푼다. 화면에는 지금 상태에 맞춘 선택(reconcileSlopeSelection)만 쓰고,
 * 잠기면 선택을 지우며, 섹션이 사라지면(다른 탭·산 해제) 화면 상태와 지도 표시를 지운다
 */
export const useSlopeSectionState = () => {
  const { isAvailable } = usePaidFeature(PaidFeature.SLOPE_ANALYSIS);
  const legs = useRouteStore((state) => state.legs);
  const profile = useRouteStore((state) => state.profile);
  const stats = useRouteStore((state) => state.stats);
  const maxSacScale = useRouteStore((state) => state.maxSacScale);
  const analysisState = useRouteStore((state) => state.analysisState);
  const hasElevationFailed = useRouteStore((state) => state.hasElevationFailed);
  const planId = useRouteStore((state) => state.planId);
  const plans = usePlanStore((state) => state.plans);
  const storedSelectedKey = useSlopeAnalysisStore((state) => state.selectedKey);
  const storedComparePlanId = useSlopeAnalysisStore((state) => state.comparePlanId);

  const mode = resolveSlopeSectionMode({
    hasRoute: legs.length > 0,
    isAvailable,
    analysisState,
    hasElevationFailed,
  });
  const isReady = mode === SlopeSectionMode.READY;

  const distribution = useMemo<DistributionDisplay | null>(() => {
    const result = isReady ? computeSlopeDistribution(profile) : null;

    return result ? buildDistributionDisplay(result) : null;
  }, [isReady, profile]);
  const sections = useMemo(() => (isReady ? findSteepSections(profile) : NO_SECTIONS), [isReady, profile]);
  const planOptions = useMemo(() => buildComparePlanOptions(plans, planId), [plans, planId]);
  const { selectedKey, comparePlanId } = reconcileSlopeSelection({
    mode,
    sections,
    planOptions,
    selectedKey: storedSelectedKey,
    comparePlanId: storedComparePlanId,
  });
  const steepSummary = useMemo(() => describeSteepSummary(summarizeSteepSections(sections)), [sections]);
  const steepRows = useMemo<SteepRowDisplay[]>(
    () => buildSteepRowDisplays(sections, selectedKey),
    [sections, selectedKey],
  );
  const difficulty = useMemo<DifficultyBasisDisplay | null>(
    () =>
      isReady && stats && stats.distance > 0
        ? describeDifficultyBasis(
            explainDifficulty({ distance: stats.distance, ascent: stats.ascent, maxSacScale }),
            maxSacScale,
          )
        : null,
    [isReady, stats, maxSacScale],
  );
  const comparePlan = plans.find((plan) => plan.id === comparePlanId) ?? null;
  const comparisonIssue = comparePlan ? findRouteComparisonIssue(comparePlan.path) : null;
  const comparisonRows = useMemo(
    () => (isReady && comparePlan ? compareRoutes(profile, comparePlan.path) : null),
    [isReady, profile, comparePlan],
  );
  const comparison = useMemo<ComparisonRowDisplay[] | null>(
    () => (comparisonRows ? buildComparisonRowDisplays(comparisonRows) : null),
    [comparisonRows],
  );

  // READY인 동안만 지도에 급경사 구간을 그린다 (다시 분석 중·잠김이면 지운다). 구간 목록이 새로 계산되면 스토어가 고른 구간을 푼다
  useEffect(() => {
    useSlopeAnalysisStore.getState().showSections(resolveMapSteepSections(mode, sections));
  }, [mode, sections]);

  // 저장된 선택을 지금 상태에 맞춘다 (잠김 → 모두 지움, 사라진 구간·계획 → 해제)
  useEffect(() => {
    const store = useSlopeAnalysisStore.getState();

    if (store.selectedKey !== selectedKey) {
      store.setSelectedKey(selectedKey);
    }

    if (store.comparePlanId !== comparePlanId) {
      store.setComparePlanId(comparePlanId);
    }
  }, [selectedKey, comparePlanId]);

  // 섹션이 사라지면(다른 탭·산 해제) 화면 상태와 지도 표시를 지운다
  useEffect(
    () => () => {
      useSlopeAnalysisStore.getState().reset();
    },
    [],
  );

  // 같은 구간을 다시 고르면 해제하고, 고를 때만 지도를 그 구간에 맞춘다
  const selectSection = (key: number) => {
    const { setSelectedKey } = useSlopeAnalysisStore.getState();

    if (selectedKey === key) {
      setSelectedKey(null);

      return;
    }

    setSelectedKey(key);

    const section = sections.find((candidate) => candidate.key === key);

    if (section && section.path.length >= 2) {
      fitToPath(section.path);
    }
  };

  const handleSelectSection = (key: number) => {
    selectSection(key);
  };

  // 마우스 편의용: 행 어디를 눌러도 고른다. 위치 버튼 안의 클릭은 버튼 핸들러가 맡으므로 건너뛴다
  const handleSectionRowClick = (event: MouseEvent<HTMLTableRowElement>, key: number) => {
    if (isInsideButton(event.target)) {
      return;
    }

    selectSection(key);
  };

  const handleComparePlanChange = (event: ChangeEvent<HTMLSelectElement>) => {
    useSlopeAnalysisStore.getState().setComparePlanId(event.target.value === '' ? null : event.target.value);
  };

  return {
    mode,
    message: MODE_MESSAGES[mode] ?? null,
    distribution,
    hasSteepSections: sections.length > 0,
    steepSummary,
    steepRows,
    difficulty,
    planOptions,
    comparePlanId: comparePlanId ?? '',
    comparison,
    comparisonMessage: comparisonIssue === null ? null : describeComparisonIssue(comparisonIssue),
    handleSelectSection,
    handleSectionRowClick,
    handleComparePlanChange,
  };
};
