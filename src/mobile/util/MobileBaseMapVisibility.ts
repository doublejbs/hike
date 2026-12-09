import { BaseMapId } from '@renderer/model/BaseMapId';
import type { BaseMapVisibility } from '@renderer/util/BaseMapVisibility';
import { resolveBaseMapVisibility } from '@renderer/util/BaseMapVisibility';

/**
 * 모바일 배경 지도 (docs/MobileSpec.md 17.6): 온라인이면 지금처럼 위성영상, 오프라인이면 위성영상을 숨기고
 * 일반 지도(오프라인 팩에 저장한 벡터 타일)를 보인다. 지명은 늘 보인다. 판정은 데스크탑 배경 지도 선택과 같은 규칙을 쓴다
 */
export const resolveMobileBaseMapVisibility = (isOnline: boolean): BaseMapVisibility =>
  resolveBaseMapVisibility({
    baseMap: isOnline ? BaseMapId.SATELLITE : BaseMapId.STANDARD,
    isBaseMapOn: true,
    isPlaceLabelsOn: true,
  });
