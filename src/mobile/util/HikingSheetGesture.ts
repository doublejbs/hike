import { HikingSheetState } from '@mobile/model/HikingSheetState';

/** 이만큼(px) 넘게 끌어야 끌기로 본다. 그보다 작으면 누르기(펼치기·접기 전환) */
export const SHEET_DRAG_THRESHOLD_PX = 24;

/**
 * 시트 머리를 누르거나 끈 뒤의 상태 (순수 함수 — 테스트 대상).
 * 조금만 움직였으면 누르기로 보고 바꾸고, 위로 끌면 펼치고 아래로 끌면 접는다
 */
export const resolveSheetGesture = (current: HikingSheetState, deltaY: number): HikingSheetState => {
  if (Math.abs(deltaY) < SHEET_DRAG_THRESHOLD_PX) {
    return current === HikingSheetState.EXPANDED ? HikingSheetState.COLLAPSED : HikingSheetState.EXPANDED;
  }

  return deltaY < 0 ? HikingSheetState.EXPANDED : HikingSheetState.COLLAPSED;
};
