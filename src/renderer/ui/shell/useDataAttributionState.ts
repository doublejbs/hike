import type { FocusEvent } from 'react';
import type { DataAttribution } from '@renderer/model/DataAttribution';
import { DATA_ATTRIBUTIONS, formatDataAttributionSummary } from '@renderer/model/DataAttribution';

export const useDataAttributionState = () => {
  const summary = formatDataAttributionSummary();

  const handleOpen = async (attribution: DataAttribution) => {
    try {
      await window.hike.openExternal(attribution.url);
    } catch {
      // 출처 링크는 부가 기능이라 실패해도 상태바에 오류를 띄우지 않는다 (F16)
    }
  };

  // 말줄임으로 숨은 항목도 키보드 포커스를 받으면 보이도록 묶음을 가로로 스크롤한다
  const handleFocus = (event: FocusEvent<HTMLButtonElement>) => {
    event.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  };

  // 포커스가 묶음 밖으로 나가면(relatedTarget이 null이어도) 처음 위치로 되돌린다
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const isInside = event.currentTarget.contains(event.relatedTarget as Node | null);

    if (isInside) {
      return;
    }

    event.currentTarget.scrollLeft = 0;
  };

  return { attributions: DATA_ATTRIBUTIONS, summary, handleOpen, handleFocus, handleBlur };
};
