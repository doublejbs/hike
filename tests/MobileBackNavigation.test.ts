import { describe, expect, it } from 'vitest';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';
import { resolveMobileBackAction } from '@mobile/util/MobileBackNavigation';
import type { MobileBackContext } from '@mobile/util/MobileBackNavigation';

const BASE: MobileBackContext = {
  isHiking: false,
  hikingOverlay: HikingOverlay.NONE,
  activeTab: MobileTab.PLANS,
  hasSelectedPlan: false,
};

describe('resolveMobileBackAction (Android 뒤로 버튼)', () => {
  it('산행 중 열린 창이 없으면 종료 확인을 띄운다 — 탭·선택한 계획과 상관없이', () => {
    expect(resolveMobileBackAction({ ...BASE, isHiking: true })).toBe(MobileBackAction.CONFIRM_END_HIKE);
    expect(
      resolveMobileBackAction({ ...BASE, isHiking: true, activeTab: MobileTab.SETTINGS, hasSelectedPlan: true }),
    ).toBe(MobileBackAction.CONFIRM_END_HIKE);
  });

  it('산행 중 종료 확인·이탈 기준 시트가 열려 있으면 닫는다', () => {
    expect(resolveMobileBackAction({ ...BASE, isHiking: true, hikingOverlay: HikingOverlay.END_CONFIRM })).toBe(
      MobileBackAction.CLOSE_HIKING_OVERLAY,
    );
    expect(
      resolveMobileBackAction({ ...BASE, isHiking: true, hikingOverlay: HikingOverlay.THRESHOLD_SHEET }),
    ).toBe(MobileBackAction.CLOSE_HIKING_OVERLAY);
  });

  it('산행 중이 아니면 산행 창 상태는 보지 않는다', () => {
    expect(resolveMobileBackAction({ ...BASE, hikingOverlay: HikingOverlay.END_CONFIRM })).toBe(
      MobileBackAction.EXIT_APP,
    );
  });

  it('설정 탭 → 계획 탭 (선택한 계획이 있어도)', () => {
    expect(resolveMobileBackAction({ ...BASE, activeTab: MobileTab.SETTINGS })).toBe(MobileBackAction.SHOW_PLANS_TAB);
    expect(resolveMobileBackAction({ ...BASE, activeTab: MobileTab.SETTINGS, hasSelectedPlan: true })).toBe(
      MobileBackAction.SHOW_PLANS_TAB,
    );
  });

  it('계획 상세 → 목록', () => {
    expect(resolveMobileBackAction({ ...BASE, hasSelectedPlan: true })).toBe(MobileBackAction.CLOSE_PLAN);
  });

  it('계획 목록 → 앱 종료', () => {
    expect(resolveMobileBackAction(BASE)).toBe(MobileBackAction.EXIT_APP);
  });
});
