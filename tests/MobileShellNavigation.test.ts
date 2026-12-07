import { describe, expect, it } from 'vitest';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileTab } from '@mobile/model/MobileTab';
import {
  INITIAL_SHELL_NAVIGATION,
  closeHikingOverlay,
  closeMissingPlanDetail,
  closePlanDetail,
  openHikingOverlay,
  openPlanDetail,
  selectShellTab,
} from '@mobile/util/MobileShellNavigation';

describe('셸 화면 이동 (docs/MobileSpec.md 14.1·14.4)', () => {
  it('처음에는 계획 목록, 상세·시트 없음', () => {
    expect(INITIAL_SHELL_NAVIGATION).toEqual({
      activeTab: MobileTab.PLANS,
      selectedPlanId: null,
      hikingOverlay: HikingOverlay.NONE,
    });
  });

  it('상세를 열면 계획 탭에서 그 계획을 보이고 열린 시트는 닫는다', () => {
    const state = openPlanDetail(
      { ...INITIAL_SHELL_NAVIGATION, hikingOverlay: HikingOverlay.THRESHOLD_SHEET },
      'plan-1',
    );

    expect(state).toEqual({
      activeTab: MobileTab.PLANS,
      selectedPlanId: 'plan-1',
      hikingOverlay: HikingOverlay.NONE,
    });
  });

  it('상세를 닫으면 목록으로 돌아가고 시트도 닫는다', () => {
    const opened = openHikingOverlay(
      openPlanDetail(INITIAL_SHELL_NAVIGATION, 'plan-1'),
      HikingOverlay.THRESHOLD_SHEET,
    );

    expect(closePlanDetail(opened)).toEqual(INITIAL_SHELL_NAVIGATION);
  });

  it('탭을 바꾸면(같은 계획 탭을 다시 눌러도) 상세가 닫힌다', () => {
    const opened = openHikingOverlay(
      openPlanDetail(INITIAL_SHELL_NAVIGATION, 'plan-1'),
      HikingOverlay.THRESHOLD_SHEET,
    );

    expect(selectShellTab(opened, MobileTab.SETTINGS)).toEqual({
      activeTab: MobileTab.SETTINGS,
      selectedPlanId: null,
      hikingOverlay: HikingOverlay.NONE,
    });
    expect(selectShellTab(opened, MobileTab.PLANS)).toEqual(INITIAL_SHELL_NAVIGATION);
  });

  it('시트 열기·닫기는 상세를 그대로 둔다', () => {
    const opened = openPlanDetail(INITIAL_SHELL_NAVIGATION, 'plan-1');
    const withSheet = openHikingOverlay(opened, HikingOverlay.THRESHOLD_SHEET);

    expect(withSheet.selectedPlanId).toBe('plan-1');
    expect(withSheet.hikingOverlay).toBe(HikingOverlay.THRESHOLD_SHEET);
    expect(closeHikingOverlay(withSheet)).toEqual(opened);
  });

  it('열어 둔 계획이 다시 읽은 목록에 없으면 상세를 닫는다', () => {
    const opened = openHikingOverlay(
      openPlanDetail(INITIAL_SHELL_NAVIGATION, 'plan-1'),
      HikingOverlay.THRESHOLD_SHEET,
    );

    expect(closeMissingPlanDetail(opened, [{ id: 'plan-2' }])).toEqual(INITIAL_SHELL_NAVIGATION);
  });

  it('계획이 목록에 있거나 상세가 닫혀 있으면 그대로 둔다', () => {
    const opened = openPlanDetail(INITIAL_SHELL_NAVIGATION, 'plan-1');

    expect(closeMissingPlanDetail(opened, [{ id: 'plan-1' }])).toBe(opened);
    expect(closeMissingPlanDetail(INITIAL_SHELL_NAVIGATION, [])).toBe(INITIAL_SHELL_NAVIGATION);
  });
});
