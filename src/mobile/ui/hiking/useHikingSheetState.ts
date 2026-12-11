import type { MouseEvent, PointerEvent } from 'react';
import { useRef, useState } from 'react';
import { HikingSheetState } from '@mobile/model/HikingSheetState';
import { resolveSheetGesture } from '@mobile/util/HikingSheetGesture';

/**
 * 산행 화면 하단 시트 (docs/MobileSpec.md 14.2): 처음엔 접혀 있고, 머리를 누르거나 위로 끌면 펼치고 아래로 끌면 접는다.
 * 손잡이 버튼의 키보드·화면 낭독기 누르기(event.detail === 0)도 전환한다
 */
export const useHikingSheetState = () => {
  const [sheetState, setSheetState] = useState(HikingSheetState.COLLAPSED);
  const startYRef = useRef<number | null>(null);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    startYRef.current = event.clientY;
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const startY = startYRef.current;

    startYRef.current = null;

    if (startY === null) {
      return;
    }

    setSheetState((current) => resolveSheetGesture(current, event.clientY - startY));
  };

  const handlePointerCancel = () => {
    startYRef.current = null;
  };

  const handleHandleClick = (event: MouseEvent<HTMLButtonElement>) => {
    // 손가락 누르기는 pointerup이 처리한다. 키보드·보조 기술의 누르기만 여기서 바꾼다
    if (event.detail !== 0) {
      return;
    }

    setSheetState((current) =>
      current === HikingSheetState.EXPANDED ? HikingSheetState.COLLAPSED : HikingSheetState.EXPANDED,
    );
  };

  return {
    isExpanded: sheetState === HikingSheetState.EXPANDED,
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
    handleHandleClick,
  };
};
