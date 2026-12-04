import type { Mountain } from '../../model/Mountain';

/** 산 탐색 목록에 한 번에 그리는 최대 행 수 (나머지는 검색어로 좁힌다) */
export const MOUNTAIN_LIST_RENDER_LIMIT = 100;

export interface LimitedMountainList {
  /** 그릴 산 (앞에서부터 상한만큼) */
  visible: Mountain[];
  /** 그리지 않은 산 수 */
  hiddenCount: number;
}

/** 목록을 앞에서부터 limit개만 남기고, 남긴 것 밖의 수를 함께 돌려준다 */
export const limitMountainList = (mountains: Mountain[], limit: number): LimitedMountainList => {
  if (mountains.length <= limit) {
    return { visible: mountains, hiddenCount: 0 };
  }

  return { visible: mountains.slice(0, limit), hiddenCount: mountains.length - limit };
};
