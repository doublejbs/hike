import { describe, expect, it } from 'vitest';
import {
  ELEVATION_SPIKE_THRESHOLD_METERS,
  removeElevationSpikes,
} from '@shared/domain/elevation/ElevationSpikeFilter';

const createTile = (size: number, value: (x: number, y: number) => number): Float32Array => {
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      heights[y * size + x] = value(x, y);
    }
  }

  return heights;
};

const getHeightAt = (heights: Float32Array, size: number, x: number, y: number): number =>
  heights[y * size + x] ?? NaN;

describe('removeElevationSpikes', () => {
  it('임계값은 200 m다', () => {
    expect(ELEVATION_SPIKE_THRESHOLD_METERS).toBe(200);
  });

  it('평평한 타일은 그대로 둔다', () => {
    const size = 16;
    const heights = createTile(size, () => 420);
    const result = removeElevationSpikes(heights, size);

    expect(Array.from(result)).toEqual(Array.from(heights));
  });

  it('주변과 크게 다른 한 점은 이웃 중앙값으로 바꾼다', () => {
    const size = 16;
    const heights = createTile(size, (x, y) => 50 + ((x + y) % 3));

    heights[8 * size + 8] = -2053;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 8, 8)).toBeGreaterThan(48);
    expect(getHeightAt(result, size, 8, 8)).toBeLessThan(53);
    expect(getHeightAt(result, size, 7, 8)).toBe(getHeightAt(heights, size, 7, 8));
  });

  it('이웃 개수가 짝수(8개)면 가운데 두 값의 평균을 중앙값으로 쓴다', () => {
    const size = 5;
    const heights = createTile(size, () => 300);

    // 중심 (2, 2)의 8방향 이웃: 100 네 개, 120 네 개 → 중앙값 (100 + 120) / 2 = 110
    heights[1 * size + 1] = 100;
    heights[1 * size + 2] = 100;
    heights[1 * size + 3] = 100;
    heights[2 * size + 1] = 100;
    heights[2 * size + 3] = 120;
    heights[3 * size + 1] = 120;
    heights[3 * size + 2] = 120;
    heights[3 * size + 3] = 120;
    heights[2 * size + 2] = -5000;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 2, 2)).toBe(110);
  });

  it('한 행 전체가 깨진 값이면 그 행의 모든 픽셀을 고친다', () => {
    const size = 256;
    const heights = createTile(size, (x, y) => 620 + ((x * 7 + y * 3) % 5));

    for (let x = 0; x < size; x += 1) {
      heights[37 * size + x] = -5734;
    }

    const result = removeElevationSpikes(heights, size);

    for (let x = 0; x < size; x += 1) {
      expect(getHeightAt(result, size, x, 37)).toBeGreaterThan(615);
      expect(getHeightAt(result, size, x, 37)).toBeLessThan(625);
    }
  });

  it('3×3 깨진 블록은 한 번의 판정으로 네 모서리만 고친다', () => {
    const size = 8;
    const heights = createTile(size, () => 300);

    // 깨진 블록 (2..4, 2..4). 모서리는 이웃 중 깨진 값이 3개(절반 미만)라 중앙값이 300이 된다.
    // 가장자리·중심은 이웃 대부분이 깨져 중앙값도 -5000이므로 그대로 남는다. 한 번에 판정하는 한계다.
    for (let y = 2; y <= 4; y += 1) {
      for (let x = 2; x <= 4; x += 1) {
        heights[y * size + x] = -5000;
      }
    }

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 2, 2)).toBe(300);
    expect(getHeightAt(result, size, 4, 2)).toBe(300);
    expect(getHeightAt(result, size, 2, 4)).toBe(300);
    expect(getHeightAt(result, size, 4, 4)).toBe(300);
    expect(getHeightAt(result, size, 3, 2)).toBe(-5000);
    expect(getHeightAt(result, size, 2, 3)).toBe(-5000);
    expect(getHeightAt(result, size, 4, 3)).toBe(-5000);
    expect(getHeightAt(result, size, 3, 4)).toBe(-5000);
    expect(getHeightAt(result, size, 3, 3)).toBe(-5000);
  });

  it('모서리 튀는 값은 이웃 3개의 중앙값으로 고친다', () => {
    const size = 8;
    // 배경 700: 가장자리 바깥(반대편 행·열)을 잘못 읽으면 이 값이 섞여 중앙값이 달라진다
    const heights = createTile(size, () => 700);

    heights[0] = -5000;
    heights[1] = 100;
    heights[size] = 110;
    heights[size + 1] = 120;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 0, 0)).toBe(110);
  });

  it('가장자리 튀는 값은 이웃 5개의 중앙값으로 고친다', () => {
    const size = 8;
    // 배경 700: 가장자리 바깥(반대편 행)을 잘못 읽으면 이 값이 섞여 중앙값이 달라진다
    const heights = createTile(size, () => 700);

    // 가장자리 (3, 0)의 이웃 5개: 130, 90, 150, 110, 100 → 정렬 90, 100, 110, 130, 150 → 중앙값 110
    heights[3] = -5000;
    heights[2] = 130;
    heights[4] = 90;
    heights[size + 2] = 150;
    heights[size + 3] = 110;
    heights[size + 4] = 100;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 3, 0)).toBe(110);
  });

  it('완만한 경사(픽셀당 30 m)는 바꾸지 않는다', () => {
    const size = 16;
    const heights = createTile(size, (x) => 30 * x);
    const result = removeElevationSpikes(heights, size);

    expect(Array.from(result)).toEqual(Array.from(heights));
  });

  it('세로로 붙은 튀는 값 두 개를 모두 고친다', () => {
    const size = 8;
    const heights = createTile(size, () => 300);

    heights[3 * size + 3] = -4417;
    heights[4 * size + 3] = -1402;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 3, 3)).toBe(300);
    expect(getHeightAt(result, size, 3, 4)).toBe(300);
  });

  it('차이가 정확히 임계값이면 바꾸지 않는다', () => {
    const size = 8;
    const heights = createTile(size, () => 300);

    heights[3 * size + 3] = 500;

    const result = removeElevationSpikes(heights, size);

    expect(getHeightAt(result, size, 3, 3)).toBe(500);
  });

  it('입력 배열을 바꾸지 않고 새 배열을 반환한다', () => {
    const size = 8;
    const heights = createTile(size, () => 300);

    heights[3 * size + 3] = -2053;

    const snapshot = Array.from(heights);
    const result = removeElevationSpikes(heights, size);

    expect(result).not.toBe(heights);
    expect(Array.from(heights)).toEqual(snapshot);
    expect(getHeightAt(result, size, 3, 3)).toBe(300);
  });

  it('높이 배열 길이가 size × size와 다르면 한국어 메시지로 에러를 던진다', () => {
    const size = 4;
    const heights = new Float32Array(10);

    expect(() => removeElevationSpikes(heights, size)).toThrow(Error);
    expect(() => removeElevationSpikes(heights, size)).toThrow(/높이 배열 길이/);
  });
});
