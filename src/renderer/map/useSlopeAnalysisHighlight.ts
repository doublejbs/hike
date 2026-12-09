import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { usePlanStore } from '@renderer/state/PlanStore';
import { selectIsSlopeOverlayVisible, useSlopeAnalysisStore } from '@renderer/state/SlopeAnalysisStore';
import { buildLineCollection, buildSteepSectionCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/**
 * 경로 탭 "경사 분석" 섹션이 READY인 동안 급경사 구간을 경로 선 위에 굵게 그리고(고른 구간은 더 굵게),
 * 비교할 계획을 고르면 그 경로를 얇은 점선으로 그린다 (F29-E). 섹션이 사라지거나 다시 분석 중·잠김이면 둘 다 지운다
 */
export const useSlopeAnalysisHighlight = (map: MaplibreMap | null): void => {
  const isOverlayVisible = useSlopeAnalysisStore(selectIsSlopeOverlayVisible);
  const sections = useSlopeAnalysisStore((state) => state.mapSections);
  const selectedKey = useSlopeAnalysisStore((state) => state.selectedKey);
  const comparePlanId = useSlopeAnalysisStore((state) => state.comparePlanId);
  const comparePlan = usePlanStore((state) => state.plans.find((plan) => plan.id === comparePlanId) ?? null);
  const comparePath = isOverlayVisible && comparePlan ? comparePlan.path : null;

  useEffect(() => {
    if (!map) {
      return;
    }

    map
      .getSource<GeoJSONSource>(MapSourceId.STEEP_SECTIONS)
      ?.setData(buildSteepSectionCollection(sections ?? [], selectedKey));
  }, [map, sections, selectedKey]);

  useEffect(() => {
    if (!map) {
      return;
    }

    map.getSource<GeoJSONSource>(MapSourceId.COMPARE_ROUTE)?.setData(buildLineCollection(comparePath ?? []));
  }, [map, comparePath]);
};
