import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatElevation } from '@renderer/util/Format';
import type { ElevationChartSample } from '@mobile/util/HikingElevationChart';
import { computeElevationChart } from '@mobile/util/HikingElevationChart';

/** 고도 그래프 높이 (px) — docs/MobileSpec.md 12.9 "약 72pt" */
export const ELEVATION_CHART_HEIGHT = 72;
/** 고도 그래프 요소 id — 진행 카드·계획 요약의 펼침 버튼이 aria-controls로 가리킨다 */
export const ELEVATION_CHART_ID = 'm-hiking-elevation-chart';

/**
 * 고도 그래프 상태: 그래프 영역 폭을 ResizeObserver로 재고, 폭에 맞춘 SVG 기하·최소/최고 고도 문구·화면 낭독 문구를 만든다.
 * 첫 폭은 화면을 그리기 전(useLayoutEffect)에 재서 첫 프레임이 비지 않게 한다. 폭을 재기 전(0)에는 기하가 null이다.
 * 진행 거리가 없으면(위치 전) 경로 프로파일만 그리고 낭독 문구에서 현재 고도를 뺀다
 */
export const useHikingElevationChartState = (
  profile: ElevationChartSample[],
  distanceAlong: number | null,
) => {
  const plotRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const element = plotRef.current;

    if (element === null) {
      return undefined;
    }

    setWidth(element.clientWidth);

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (entry !== undefined) {
        setWidth(entry.contentRect.width);
      }
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  const chart = useMemo(
    () => computeElevationChart({ profile, distanceAlong, width, height: ELEVATION_CHART_HEIGHT }),
    [profile, distanceAlong, width],
  );

  const describeAriaLabel = (): string => {
    if (chart === null) {
      return '고도 그래프';
    }

    const range = `최저 ${formatElevation(chart.minElevation)} · 최고 ${formatElevation(chart.maxElevation)}`;

    return chart.hasProgress
      ? `고도 그래프 · 현재 ${formatElevation(chart.currentElevation)} · ${range}`
      : `고도 그래프 · ${range}`;
  };

  const ariaLabel = describeAriaLabel();

  return {
    plotRef,
    width,
    chart,
    ariaLabel,
    maxElevationText: chart === null ? '' : formatElevation(chart.maxElevation),
    minElevationText: chart === null ? '' : formatElevation(chart.minElevation),
  };
};
