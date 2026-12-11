import { describe, expect, it } from 'vitest';
import { HikingSheetState } from '@mobile/model/HikingSheetState';
import { resolveSheetGesture, SHEET_DRAG_THRESHOLD_PX } from '@mobile/util/HikingSheetGesture';

describe('resolveSheetGesture', () => {
  it('조금만 움직이면 누르기로 보고 펼치기·접기를 바꾼다', () => {
    expect(resolveSheetGesture(HikingSheetState.COLLAPSED, 0)).toBe(HikingSheetState.EXPANDED);
    expect(resolveSheetGesture(HikingSheetState.EXPANDED, SHEET_DRAG_THRESHOLD_PX - 1)).toBe(
      HikingSheetState.COLLAPSED,
    );
  });

  it('위로 끌면 펼치고 아래로 끌면 접는다', () => {
    expect(resolveSheetGesture(HikingSheetState.COLLAPSED, -80)).toBe(HikingSheetState.EXPANDED);
    expect(resolveSheetGesture(HikingSheetState.EXPANDED, -80)).toBe(HikingSheetState.EXPANDED);
    expect(resolveSheetGesture(HikingSheetState.EXPANDED, 80)).toBe(HikingSheetState.COLLAPSED);
    expect(resolveSheetGesture(HikingSheetState.COLLAPSED, 80)).toBe(HikingSheetState.COLLAPSED);
  });
});
