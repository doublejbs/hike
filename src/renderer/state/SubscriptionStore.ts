import { create } from 'zustand';
import type { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import type { Entitlement } from '@shared/billing/Entitlement';
import { FREE_ENTITLEMENT, canUseFeature, resolveEntitlement } from '@shared/billing/Entitlement';
import type { PaidFeature } from '@shared/billing/PaidFeature';
import type { Subscription } from '@shared/billing/Subscription';
import { LoadState } from '@renderer/model/LoadState';
import type { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import type { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';

interface SubscriptionState {
  /** 구독 상태 읽기: IDLE(아직)·LOADING(처음 읽는 중)·READY·ERROR(실패 — 무료로 본다) */
  loadState: LoadState;
  /** 이미 읽은 상태를 다시 읽는 중 (새로 고침 — 화면은 이전 값을 유지한다) */
  isRefreshing: boolean;
  /** 본인 구독 행. 없으면 null */
  subscription: Subscription | null;
  /** 베타 기간 전체 개방 여부 (F14-B, app_settings). 구독 읽기와 함께 읽고, 읽지 못했으면 false(닫힘) */
  isBetaOpen: boolean;
  /**
   * 화면 판정 기준 시각(ms). 읽은 시각으로 두고, 혜택이 끝나는 시각에 SubscriptionService가 다시 맞춘다 —
   * 셀렉터가 순수하면서도 기간이 끝나면 잠금이 다시 걸린다.
   */
  clockMs: number;
  pendingAction: SubscriptionAction | null;
  /** 작업 실패 코드 (화면에는 toBillingErrorMessage 문구). authKey·customerKey 같은 값은 담지 않는다 */
  errorCode: BillingErrorCode | null;
  /** 약관·웹 구독 화면 같은 외부 링크를 열지 못했다 */
  hasLinkError: boolean;
  notice: SubscriptionNotice | null;
  /** 구독 화면(대화상자)이 열려 있는지 */
  isDialogOpen: boolean;
  beginLoading: () => void;
  setLoaded: (subscription: Subscription | null, nowMs: number, isBetaOpen: boolean) => void;
  setLoadFailed: () => void;
  setClock: (nowMs: number) => void;
  /** 다른 작업이 없을 때만 시작한다. 시작했으면 true (오류·안내는 지운다) */
  beginAction: (action: SubscriptionAction) => boolean;
  finishAction: () => void;
  setError: (errorCode: BillingErrorCode | null) => void;
  setLinkError: (hasLinkError: boolean) => void;
  setNotice: (notice: SubscriptionNotice | null) => void;
  /** 연다. 지난 안내·오류는 지우고, notice를 주면 그 안내와 함께 연다 */
  openDialog: (notice?: SubscriptionNotice | null) => void;
  closeDialog: () => void;
  reset: () => void;
}

const INITIAL_STATE = {
  loadState: LoadState.IDLE,
  isRefreshing: false,
  subscription: null,
  isBetaOpen: false,
  clockMs: 0,
  pendingAction: null,
  errorCode: null,
  hasLinkError: false,
  notice: null,
  isDialogOpen: false,
};

export const useSubscriptionStore = create<SubscriptionState>()((set, get) => ({
  ...INITIAL_STATE,
  beginLoading: () => {
    if (get().loadState === LoadState.READY) {
      set({ isRefreshing: true });

      return;
    }

    set({ loadState: LoadState.LOADING, isRefreshing: false });
  },
  setLoaded: (subscription, nowMs, isBetaOpen) =>
    set({ loadState: LoadState.READY, isRefreshing: false, subscription, isBetaOpen, clockMs: nowMs }),
  // 읽지 못하면 무료(잠금)로 본다 — 이전 값(구독·베타)을 남겨 잠금을 풀어 두지 않는다
  setLoadFailed: () => set({ loadState: LoadState.ERROR, isRefreshing: false, subscription: null, isBetaOpen: false }),
  setClock: (nowMs) => set({ clockMs: nowMs }),
  beginAction: (action) => {
    if (get().pendingAction !== null) {
      return false;
    }

    set({ pendingAction: action, errorCode: null, hasLinkError: false, notice: null });

    return true;
  },
  finishAction: () => set({ pendingAction: null }),
  setError: (errorCode) => set({ errorCode }),
  setLinkError: (hasLinkError) => set({ hasLinkError }),
  setNotice: (notice) => set({ notice }),
  openDialog: (notice = null) => set({ isDialogOpen: true, notice, errorCode: null, hasLinkError: false }),
  closeDialog: () => set({ isDialogOpen: false, notice: null, errorCode: null, hasLinkError: false }),
  reset: () => set(INITIAL_STATE),
}));

type EntitlementSource = Pick<SubscriptionState, 'loadState' | 'subscription' | 'isBetaOpen'>;

/**
 * 주어진 시각 기준의 범위. 읽기에 성공한 상태(READY)에서만 구독자·베타 개방일 수 있다 — 미로드·실패는 무료(베타도 닫힘)
 */
export const selectCurrentEntitlement = (state: EntitlementSource, nowMs: number): Entitlement =>
  state.loadState === LoadState.READY
    ? resolveEntitlement(state.subscription, nowMs, state.isBetaOpen)
    : FREE_ENTITLEMENT;

/** 화면용: 스토어의 판정 시각(clockMs) 기준 범위 */
export const selectEntitlement = (state: EntitlementSource & Pick<SubscriptionState, 'clockMs'>): Entitlement =>
  selectCurrentEntitlement(state, state.clockMs);

/** 화면용 boolean 셀렉터 (값이 바뀔 때만 다시 그린다) */
export const selectCanUseFeature =
  (feature: PaidFeature) =>
  (state: EntitlementSource & Pick<SubscriptionState, 'clockMs'>): boolean =>
    canUseFeature(selectEntitlement(state), feature);
