/** 주변 이웃 중앙값과 이 값(m)을 넘게 차이 나면 튀는 값으로 보고 중앙값으로 바꾼다 */
export const ELEVATION_SPIKE_THRESHOLD_METERS = 200;

/** 이웃 픽셀 최대 개수 (8방향) */
const MAX_NEIGHBOR_COUNT = 8;

/** 자기 자신을 뺀 8방향 오프셋 [dx, dy] */
const NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** 앞쪽 count개만 삽입 정렬한다 (이웃은 최대 8개라 이 방식이 충분히 빠르다) */
const sortPrefix = (values: Float64Array, count: number): void => {
  for (let i = 1; i < count; i += 1) {
    const current = values[i]!;
    let j = i - 1;

    while (j >= 0 && values[j]! > current) {
      values[j + 1] = values[j]!;
      j -= 1;
    }

    values[j + 1] = current;
  }
};

/** 앞쪽 count개의 중앙값. 개수가 짝수면 가운데 두 값의 평균 */
const computeMedian = (values: Float64Array, count: number): number => {
  sortPrefix(values, count);

  const middle = Math.floor(count / 2);

  if (count % 2 === 1) {
    return values[middle]!;
  }

  return (values[middle - 1]! + values[middle]!) / 2;
};

/**
 * DEM 타일의 튀는 값(깨진 픽셀)을 고친다.
 * 픽셀마다 타일 안 이웃(최대 8개)의 중앙값과 비교해 임계값을 넘게 차이 나면 중앙값으로 바꾼다.
 * 판정은 원래 값만 보고 한 번에 하므로, 바꾼 값이 다른 픽셀 판정에 영향을 주지 않는다. 입력 배열은 건드리지 않는다.
 */
export const removeElevationSpikes = (heights: Float32Array, size: number): Float32Array => {
  const expectedLength = size * size;

  // 타일 크기와 배열 길이가 맞지 않으면 잘못된 인덱스로 읽기 전에 막는다
  if (heights.length !== expectedLength) {
    throw new Error(
      `높이 배열 길이(${heights.length})가 타일 크기 ${size}×${size}(= ${expectedLength})와 다릅니다.`,
    );
  }

  const result = new Float32Array(heights);
  const scratch = new Float64Array(MAX_NEIGHBOR_COUNT);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let count = 0;

      for (const [dx, dy] of NEIGHBOR_OFFSETS) {
        const nx = x + dx;
        const ny = y + dy;

        if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
          scratch[count] = heights[ny * size + nx] ?? 0;
          count += 1;
        }
      }

      if (count === 0) {
        continue;
      }

      const index = y * size + x;
      const original = heights[index] ?? 0;
      const median = computeMedian(scratch, count);

      if (Math.abs(original - median) > ELEVATION_SPIKE_THRESHOLD_METERS) {
        result[index] = median;
      }
    }
  }

  return result;
};
