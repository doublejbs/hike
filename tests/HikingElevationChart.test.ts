import { describe, expect, it } from 'vitest';
import {
  ELEVATION_CHART_PADDING_Y,
  computeElevationChart,
  type ElevationChartGeometry,
  type ElevationChartSample,
} from '@mobile/util/HikingElevationChart';

const WIDTH = 300;
const HEIGHT = 72;

// 0–500 m 100→200 m 오르막, 500–1,000 m 200→150 m 내리막
const PROFILE: ElevationChartSample[] = [
  { distance: 0, elevation: 100 },
  { distance: 500, elevation: 200 },
  { distance: 1000, elevation: 150 },
];

/** SVG 경로 문자열의 (x, y) 좌표 목록 */
const parsePoints = (path: string): [number, number][] => {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const points: [number, number][] = [];

  for (let i = 0; i + 1 < numbers.length; i += 2) {
    points.push([numbers[i]!, numbers[i + 1]!]);
  }

  return points;
};

const requireChart = (
  profile: ElevationChartSample[],
  distanceAlong: number | null,
  width = WIDTH,
  height = HEIGHT,
): ElevationChartGeometry => {
  const chart = computeElevationChart({ profile, distanceAlong, width, height });

  if (!chart) {
    throw new Error('그래프를 만들지 못했습니다.');
  }

  return chart;
};

/** 고도 → y (위쪽 여백·아래쪽 여백 안에서 최고가 위) */
const toY = (elevation: number, min: number, max: number): number =>
  ELEVATION_CHART_PADDING_Y + (1 - (elevation - min) / (max - min)) * (HEIGHT - 2 * ELEVATION_CHART_PADDING_Y);

describe('computeElevationChart (산행 고도 그래프)', () => {
  it('최소·최고 고도를 돌려준다', () => {
    const chart = requireChart(PROFILE, 250);

    expect(chart.minElevation).toBe(100);
    expect(chart.maxElevation).toBe(200);
  });

  it('지나온 영역은 진행 지점에서 끝나고, 남은 영역은 같은 지점에서 시작한다', () => {
    const chart = requireChart(PROFILE, 250);

    // 250 m = 폭의 1/4, 고도 150 m(100→200의 절반)
    expect(chart.currentX).toBeCloseTo(WIDTH / 4, 1);
    expect(chart.currentElevation).toBeCloseTo(150, 5);
    expect(chart.currentY).toBeCloseTo(toY(150, 100, 200), 1);

    const passed = parsePoints(chart.passedAreaPath);
    const remaining = parsePoints(chart.remainingAreaPath);

    // 지나온 영역: 바닥(0) → 출발점 → 진행 지점 → 바닥
    expect(passed[0]).toEqual([0, HEIGHT]);
    expect(passed[1]![0]).toBe(0);
    expect(passed[1]![1]).toBeCloseTo(toY(100, 100, 200), 1);
    expect(passed.at(-2)![0]).toBeCloseTo(chart.currentX, 1);
    expect(passed.at(-2)![1]).toBeCloseTo(chart.currentY, 1);
    expect(passed.at(-1)![0]).toBeCloseTo(chart.currentX, 1);
    expect(passed.at(-1)![1]).toBe(HEIGHT);
    expect(passed.every(([x]) => x <= chart.currentX + 0.1)).toBe(true);

    // 남은 영역: 바닥(진행 지점) → 진행 지점 → … → 도착점 → 바닥(끝)
    expect(remaining[0]![0]).toBeCloseTo(chart.currentX, 1);
    expect(remaining[0]![1]).toBe(HEIGHT);
    expect(remaining[1]![0]).toBeCloseTo(chart.currentX, 1);
    expect(remaining[1]![1]).toBeCloseTo(chart.currentY, 1);
    expect(remaining.at(-1)).toEqual([WIDTH, HEIGHT]);
    expect(remaining.every(([x]) => x >= chart.currentX - 0.1)).toBe(true);
    // 꼭대기(500 m, 200 m)는 남은 영역에 있다
    expect(remaining.some(([x, y]) => Math.abs(x - WIDTH / 2) < 0.1 && Math.abs(y - ELEVATION_CHART_PADDING_Y) < 0.1)).toBe(
      true,
    );
  });

  it('간추려도 분할 지점은 정확한 보간 위치다', () => {
    const dense: ElevationChartSample[] = Array.from({ length: 5_001 }, (_, i) => ({
      distance: i * 2,
      elevation: 300 + 100 * Math.sin(i / 200),
    }));
    const distanceAlong = 3_333.3;
    const chart = requireChart(dense, distanceAlong, 120);
    const i = Math.floor(distanceAlong / 2);
    const t = (distanceAlong - i * 2) / 2;
    const expectedElevation = (1 - t) * dense[i]!.elevation + t * dense[i + 1]!.elevation;

    expect(chart.currentX).toBeCloseTo((distanceAlong / 10_000) * 120, 1);
    expect(chart.currentElevation).toBeCloseTo(expectedElevation, 5);
    expect(parsePoints(chart.passedAreaPath).at(-2)![0]).toBeCloseTo(chart.currentX, 1);
    expect(parsePoints(chart.remainingAreaPath)[1]![0]).toBeCloseTo(chart.currentX, 1);
  });

  it('꼭짓점이 많으면 폭 픽셀 수 정도로 간추리고, 봉우리·골짜기는 남긴다', () => {
    const dense: ElevationChartSample[] = Array.from({ length: 10_000 }, (_, i) => ({
      distance: i,
      elevation: i === 4_321 ? 900 : i === 7_000 ? 50 : 300,
    }));
    const width = 100;
    const chart = requireChart(dense, 5_000, width);
    const points = [...parsePoints(chart.passedAreaPath), ...parsePoints(chart.remainingAreaPath)];

    // 열마다 최저·최고 두 점 + 분할 지점·바닥 몇 개
    expect(points.length).toBeLessThanOrEqual(2 * width + 10);
    expect(chart.maxElevation).toBe(900);
    expect(chart.minElevation).toBe(50);
    expect(points.some(([, y]) => Math.abs(y - ELEVATION_CHART_PADDING_Y) < 0.1)).toBe(true);
    expect(points.some(([, y]) => Math.abs(y - (HEIGHT - ELEVATION_CHART_PADDING_Y)) < 0.1)).toBe(true);
  });

  it('평지(고도 범위 0)는 가운데 선으로 그린다', () => {
    const flat: ElevationChartSample[] = [
      { distance: 0, elevation: 300 },
      { distance: 400, elevation: 300 },
      { distance: 800, elevation: 300 },
    ];
    const chart = requireChart(flat, 200);
    const lines = [...parsePoints(chart.passedAreaPath), ...parsePoints(chart.remainingAreaPath)].filter(
      ([, y]) => y !== HEIGHT,
    );

    expect(chart.minElevation).toBe(300);
    expect(chart.maxElevation).toBe(300);
    expect(chart.currentY).toBe(HEIGHT / 2);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every(([, y]) => y === HEIGHT / 2)).toBe(true);
  });

  it('진행 0이면 지나온 영역이 없고 현재 위치는 왼쪽 끝', () => {
    const chart = requireChart(PROFILE, 0);

    expect(chart.passedAreaPath).toBe('');
    expect(chart.currentX).toBe(0);
    expect(chart.currentElevation).toBe(100);
    expect(parsePoints(chart.remainingAreaPath)[0]).toEqual([0, HEIGHT]);
  });

  it('끝이면 남은 영역이 없고 현재 위치는 오른쪽 끝', () => {
    const chart = requireChart(PROFILE, 1000);

    expect(chart.remainingAreaPath).toBe('');
    expect(chart.currentX).toBe(WIDTH);
    expect(chart.currentElevation).toBe(150);
    expect(parsePoints(chart.passedAreaPath).at(-1)).toEqual([WIDTH, HEIGHT]);
  });

  it('진행 거리가 있으면 진행 표시(세로선·점)를 그린다', () => {
    expect(requireChart(PROFILE, 250).hasProgress).toBe(true);
    expect(requireChart(PROFILE, 0).hasProgress).toBe(true);
  });

  it('진행 거리가 없으면(위치 전) 경로 전체를 남은 영역으로 그리고 진행 표시는 없다 (docs/MobileSpec.md 14.1)', () => {
    const chart = requireChart(PROFILE, null);
    const remaining = parsePoints(chart.remainingAreaPath);

    expect(chart.hasProgress).toBe(false);
    expect(chart.passedAreaPath).toBe('');
    expect(remaining[0]).toEqual([0, HEIGHT]);
    expect(remaining.at(-1)).toEqual([WIDTH, HEIGHT]);
    expect(chart.minElevation).toBe(100);
    expect(chart.maxElevation).toBe(200);
  });

  it('진행 거리는 [0, 전체]로 맞춘다', () => {
    expect(requireChart(PROFILE, -50).currentX).toBe(0);
    expect(requireChart(PROFILE, -50).passedAreaPath).toBe('');
    expect(requireChart(PROFILE, 1_200).currentX).toBe(WIDTH);
    expect(requireChart(PROFILE, 1_200).remainingAreaPath).toBe('');
    expect(requireChart(PROFILE, Number.NaN).currentX).toBe(0);
  });

  it('그릴 수 없으면 null (2점 미만·전체 거리 0·폭이나 높이 0)', () => {
    expect(computeElevationChart({ profile: [], distanceAlong: 0, width: WIDTH, height: HEIGHT })).toBeNull();
    expect(
      computeElevationChart({ profile: [PROFILE[0]!], distanceAlong: 0, width: WIDTH, height: HEIGHT }),
    ).toBeNull();
    expect(
      computeElevationChart({
        profile: [PROFILE[0]!, { distance: 0, elevation: 120 }],
        distanceAlong: 0,
        width: WIDTH,
        height: HEIGHT,
      }),
    ).toBeNull();
    expect(computeElevationChart({ profile: PROFILE, distanceAlong: 0, width: 0, height: HEIGHT })).toBeNull();
    expect(computeElevationChart({ profile: PROFILE, distanceAlong: 0, width: WIDTH, height: 0 })).toBeNull();
  });
});
