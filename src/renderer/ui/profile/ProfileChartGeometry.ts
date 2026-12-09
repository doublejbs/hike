import type { GradeBand } from '@shared/model/GradeBand';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { classifyGrade, computeSegmentGrades } from '@shared/domain/route/Grade';
import { GRADE_BAND_META } from '@renderer/data/ObjectCatalog';
import { computeNiceScale } from '@renderer/util/NiceTicks';

export const CHART_MARGIN = { top: 14, right: 14, bottom: 20, left: 46 };

interface GradeSegment {
  band: GradeBand;
  color: string;
  d: string;
}

export interface ChartGeometry {
  width: number;
  height: number;
  innerWidth: number;
  innerHeight: number;
  maxDistance: number;
  yMin: number;
  yMax: number;
  xTicks: number[];
  yTicks: number[];
  areaPath: string;
  segments: GradeSegment[];
  toX: (distance: number) => number;
  toY: (elevation: number) => number;
  toDistance: (x: number) => number;
}

/** 프로파일 → SVG 좌표계 (축 눈금, 면적, 경사 구간별 선) */
export const buildChartGeometry = (profile: ProfileSample[], width: number, height: number): ChartGeometry | null => {
  const last = profile.at(-1);

  if (profile.length < 2 || !last || width <= CHART_MARGIN.left + CHART_MARGIN.right || height <= 40) {
    return null;
  }

  const innerWidth = width - CHART_MARGIN.left - CHART_MARGIN.right;
  const innerHeight = height - CHART_MARGIN.top - CHART_MARGIN.bottom;
  const maxDistance = Math.max(1, last.distance);
  const elevations = profile.map((sample) => sample.elevation);
  const rawMin = Math.min(...elevations);
  const rawMax = Math.max(...elevations);
  const padding = Math.max(10, (rawMax - rawMin) * 0.08);
  const yScale = computeNiceScale(rawMin - padding, rawMax + padding, Math.max(2, Math.floor(innerHeight / 34)));
  const xScale = computeNiceScale(0, maxDistance / 1000, Math.max(2, Math.floor(innerWidth / 90)));
  const toX = (distance: number) => CHART_MARGIN.left + (distance / maxDistance) * innerWidth;
  const toY = (elevation: number) =>
    CHART_MARGIN.top + innerHeight * (1 - (elevation - yScale.min) / (yScale.max - yScale.min || 1));
  const toDistance = (x: number) =>
    Math.min(maxDistance, Math.max(0, ((x - CHART_MARGIN.left) / innerWidth) * maxDistance));
  const points = profile.map((sample) => `${toX(sample.distance).toFixed(1)} ${toY(sample.elevation).toFixed(1)}`);
  const baseline = (CHART_MARGIN.top + innerHeight).toFixed(1);
  const areaPath = `M${toX(0).toFixed(1)} ${baseline} L${points.join(' L')} L${toX(maxDistance).toFixed(1)} ${baseline} Z`;
  const segments: GradeSegment[] = [];
  let currentBand: GradeBand | null = null;
  let currentPoints: string[] = [];
  const grades = computeSegmentGrades(profile);

  for (let i = 0; i < grades.length; i += 1) {
    const band = classifyGrade(grades[i] ?? 0);

    if (band !== currentBand) {
      if (currentBand && currentPoints.length > 1) {
        segments.push({ band: currentBand, color: GRADE_BAND_META[currentBand].color, d: `M${currentPoints.join(' L')}` });
      }

      currentBand = band;
      currentPoints = [points[i] ?? ''];
    }

    currentPoints.push(points[i + 1] ?? '');
  }

  if (currentBand && currentPoints.length > 1) {
    segments.push({ band: currentBand, color: GRADE_BAND_META[currentBand].color, d: `M${currentPoints.join(' L')}` });
  }

  return {
    width,
    height,
    innerWidth,
    innerHeight,
    maxDistance,
    yMin: yScale.min,
    yMax: yScale.max,
    xTicks: xScale.ticks.filter((tick) => tick * 1000 <= maxDistance + 1e-6),
    yTicks: yScale.ticks,
    areaPath,
    segments,
    toX,
    toY,
    toDistance,
  };
};
