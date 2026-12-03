interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

const niceStep = (rawStep: number): number => {
  const exponent = Math.floor(Math.log10(rawStep));
  const base = 10 ** exponent;
  const fraction = rawStep / base;

  if (fraction <= 1) {
    return base;
  }

  if (fraction <= 2) {
    return 2 * base;
  }

  if (fraction <= 2.5) {
    return 2.5 * base;
  }

  if (fraction <= 5) {
    return 5 * base;
  }

  return 10 * base;
};

/** 축 눈금용 보기 좋은 범위와 간격을 계산한다 */
export const computeNiceScale = (min: number, max: number, targetCount: number): NiceScale => {
  const span = max - min;
  const safeSpan = span > 0 ? span : Math.max(1, Math.abs(max) * 0.1);
  const step = niceStep(safeSpan / Math.max(1, targetCount));
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.max(niceMin + step, Math.ceil(max / step) * step);
  const ticks: number[] = [];

  for (let value = niceMin; value <= niceMax + step * 1e-6; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }

  return { min: niceMin, max: niceMax, step, ticks };
};
