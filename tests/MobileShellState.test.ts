import { describe, expect, it } from 'vitest';
import { LoadState } from '@renderer/model/LoadState';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { MobileTab } from '@mobile/model/MobileTab';
import { DEFAULT_MOBILE_TAB, MOBILE_TAB_ITEMS } from '@mobile/model/MobileTabItem';
import { resolvePlanListStatus } from '@mobile/util/MobilePlanListState';
import {
  SUBSCRIPTION_CHECKING_LABEL,
  SUBSCRIPTION_FREE_LABEL,
  SUBSCRIPTION_PLUS_LABEL,
  describeSubscriptionLabel,
} from '@mobile/util/MobileSubscriptionLabel';

describe('모바일 하단 탭', () => {
  it('M0 탭은 계획·설정 순서이고 계획 탭이 기본이다', () => {
    expect(MOBILE_TAB_ITEMS).toEqual([
      { tab: MobileTab.PLANS, label: '계획' },
      { tab: MobileTab.SETTINGS, label: '설정' },
    ]);
    expect(DEFAULT_MOBILE_TAB).toBe(MobileTab.PLANS);
  });
});

describe('resolvePlanListStatus (계획 탭 화면 상태)', () => {
  it('읽기 전·처음 읽는 중이면 불러오는 중', () => {
    expect(resolvePlanListStatus(LoadState.IDLE, 0, true)).toBe(MobilePlanListStatus.LOADING);
    expect(resolvePlanListStatus(LoadState.LOADING, 0, true)).toBe(MobilePlanListStatus.LOADING);
  });

  it('이미 목록이 있으면 다시 읽는 동안 목록을 그대로 보인다', () => {
    expect(resolvePlanListStatus(LoadState.LOADING, 2, true)).toBe(MobilePlanListStatus.READY);
  });

  it('읽은 목록이 비었으면 빈 목록, 있으면 목록', () => {
    expect(resolvePlanListStatus(LoadState.READY, 0, true)).toBe(MobilePlanListStatus.EMPTY);
    expect(resolvePlanListStatus(LoadState.READY, 3, true)).toBe(MobilePlanListStatus.READY);
  });

  it('실패하면 이전 목록이 있어도 실패(다시 시도)', () => {
    expect(resolvePlanListStatus(LoadState.ERROR, 0, true)).toBe(MobilePlanListStatus.ERROR);
    expect(resolvePlanListStatus(LoadState.ERROR, 2, true)).toBe(MobilePlanListStatus.ERROR);
  });

  it('비로그인이면 목록 상태와 상관없이 로그인 안내 (F12-A)', () => {
    expect(resolvePlanListStatus(LoadState.IDLE, 0, false)).toBe(MobilePlanListStatus.SIGNED_OUT);
    expect(resolvePlanListStatus(LoadState.READY, 2, false)).toBe(MobilePlanListStatus.SIGNED_OUT);
    // 실패 상태가 남아 있어도 비로그인 안내가 먼저다
    expect(resolvePlanListStatus(LoadState.ERROR, 0, false)).toBe(MobilePlanListStatus.SIGNED_OUT);
  });
});

describe('describeSubscriptionLabel (설정 탭 구독 상태)', () => {
  it('읽기 전·읽는 중이면 확인 중', () => {
    expect(describeSubscriptionLabel(LoadState.IDLE, false)).toBe(SUBSCRIPTION_CHECKING_LABEL);
    expect(describeSubscriptionLabel(LoadState.LOADING, false)).toBe(SUBSCRIPTION_CHECKING_LABEL);
  });

  it('구독 중이면 Plus, 아니면 무료', () => {
    expect(describeSubscriptionLabel(LoadState.READY, true)).toBe('Trail Studio Plus 이용 중');
    expect(SUBSCRIPTION_PLUS_LABEL).toBe('Trail Studio Plus 이용 중');
    expect(describeSubscriptionLabel(LoadState.READY, false)).toBe('무료');
  });

  it('읽기에 실패하면 무료로 본다', () => {
    expect(describeSubscriptionLabel(LoadState.ERROR, false)).toBe(SUBSCRIPTION_FREE_LABEL);
  });
});
