import { BaseMapId } from '@renderer/model/BaseMapId';

interface BaseMapVisibilityInput {
  baseMap: BaseMapId;
  /** "배경 지도" 토글 (LayerId.SATELLITE) */
  isBaseMapOn: boolean;
  /** "지명·도로명" 토글 (LayerId.PLACE_LABELS) */
  isPlaceLabelsOn: boolean;
}

export interface BaseMapVisibility {
  isSatelliteVisible: boolean;
  isStandardVisible: boolean;
  isPlaceLabelsVisible: boolean;
}

/** 배경 종류·토글로 위성영상·일반 지도·지명 레이어의 표시 여부를 정한다 */
export const resolveBaseMapVisibility = ({
  baseMap,
  isBaseMapOn,
  isPlaceLabelsOn,
}: BaseMapVisibilityInput): BaseMapVisibility => ({
  isSatelliteVisible: isBaseMapOn && baseMap === BaseMapId.SATELLITE,
  isStandardVisible: isBaseMapOn && baseMap === BaseMapId.STANDARD,
  isPlaceLabelsVisible: isPlaceLabelsOn,
});

/** 배경 지도 선택 버튼의 방향키 이동: enum 순서에서 step만큼 옮기고 양끝에서는 반대쪽으로 돌아온다 */
export const getNextBaseMapId = (current: BaseMapId, step: number): BaseMapId => {
  const ids = Object.values(BaseMapId);
  const currentIndex = ids.indexOf(current);
  const nextIndex = (((currentIndex + step) % ids.length) + ids.length) % ids.length;

  return ids[nextIndex] ?? current;
};
