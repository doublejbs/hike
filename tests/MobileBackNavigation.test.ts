import { describe, expect, it } from 'vitest';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';
import { resolveMobileBackAction } from '@mobile/util/MobileBackNavigation';
import type { MobileBackContext } from '@mobile/util/MobileBackNavigation';

const BASE: MobileBackContext = {
  isLoginDialogOpen: false,
  hikingOverlay: HikingOverlay.NONE,
  isFieldReportOpen: false,
  activeTab: MobileTab.PLANS,
  hasSelectedPlan: false,
};

describe('resolveMobileBackAction (Android 뒤로 버튼, docs/MobileSpec.md 14.2)', () => {
  it('로그인 창이 열려 있으면 탭·상세·시트보다 먼저 로그인 창을 닫는다', () => {
    expect(resolveMobileBackAction({ ...BASE, isLoginDialogOpen: true })).toBe(MobileBackAction.CLOSE_LOGIN_DIALOG);
    expect(
      resolveMobileBackAction({
        isLoginDialogOpen: true,
        activeTab: MobileTab.SETTINGS,
        hasSelectedPlan: true,
        hikingOverlay: HikingOverlay.THRESHOLD_SHEET,
        isFieldReportOpen: true,
      }),
    ).toBe(MobileBackAction.CLOSE_LOGIN_DIALOG);
  });

  it('계획 상세에서 이탈 기준 시트가 열려 있으면 시트를 닫는다', () => {
    expect(
      resolveMobileBackAction({
        ...BASE,
        hasSelectedPlan: true,
        hikingOverlay: HikingOverlay.THRESHOLD_SHEET,
      }),
    ).toBe(MobileBackAction.CLOSE_HIKING_OVERLAY);
  });

  it('현장 제보 창(십자선·작성 시트·제보 시트)은 로그인 창 다음, 이탈 기준 시트보다 먼저 닫는다 (16)', () => {
    expect(resolveMobileBackAction({ ...BASE, hasSelectedPlan: true, isFieldReportOpen: true })).toBe(
      MobileBackAction.CLOSE_FIELD_REPORT,
    );
    expect(
      resolveMobileBackAction({
        ...BASE,
        hasSelectedPlan: true,
        isFieldReportOpen: true,
        hikingOverlay: HikingOverlay.THRESHOLD_SHEET,
      }),
    ).toBe(MobileBackAction.CLOSE_FIELD_REPORT);
    expect(
      resolveMobileBackAction({ ...BASE, hasSelectedPlan: true, isFieldReportOpen: true, isLoginDialogOpen: true }),
    ).toBe(MobileBackAction.CLOSE_LOGIN_DIALOG);
  });

  it('상세가 보이지 않으면 남은 현장 제보 상태는 보지 않는다', () => {
    expect(resolveMobileBackAction({ ...BASE, isFieldReportOpen: true })).toBe(MobileBackAction.EXIT_APP);
    expect(resolveMobileBackAction({ ...BASE, activeTab: MobileTab.SETTINGS, isFieldReportOpen: true })).toBe(
      MobileBackAction.SHOW_PLANS_TAB,
    );
  });

  it('계획 상세 → 목록 (종료 확인 없이 바로)', () => {
    expect(resolveMobileBackAction({ ...BASE, hasSelectedPlan: true })).toBe(MobileBackAction.CLOSE_PLAN);
  });

  it('상세가 보이지 않으면 남은 시트 상태는 보지 않는다', () => {
    expect(resolveMobileBackAction({ ...BASE, hikingOverlay: HikingOverlay.THRESHOLD_SHEET })).toBe(
      MobileBackAction.EXIT_APP,
    );
    expect(
      resolveMobileBackAction({
        ...BASE,
        activeTab: MobileTab.SETTINGS,
        hasSelectedPlan: true,
        hikingOverlay: HikingOverlay.THRESHOLD_SHEET,
      }),
    ).toBe(MobileBackAction.SHOW_PLANS_TAB);
  });

  it('설정 탭 → 계획 탭 (선택한 계획이 있어도)', () => {
    expect(resolveMobileBackAction({ ...BASE, activeTab: MobileTab.SETTINGS })).toBe(
      MobileBackAction.SHOW_PLANS_TAB,
    );
    expect(resolveMobileBackAction({ ...BASE, activeTab: MobileTab.SETTINGS, hasSelectedPlan: true })).toBe(
      MobileBackAction.SHOW_PLANS_TAB,
    );
  });

  it('계획 목록 → 앱 종료', () => {
    expect(resolveMobileBackAction(BASE)).toBe(MobileBackAction.EXIT_APP);
  });

  it('종료 확인 동작은 없다 (14.3)', () => {
    expect(Object.keys(MobileBackAction)).not.toContain('CONFIRM_END_HIKE');
    expect(Object.keys(HikingOverlay)).not.toContain('END_CONFIRM');
  });
});
