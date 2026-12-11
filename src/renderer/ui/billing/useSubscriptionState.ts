import type { ChangeEvent } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { formatWon, resolvePrice } from '@shared/billing/BillingPricing';
import { normalizeCustomerPhone } from '@shared/billing/CustomerPhone';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { isPlanInterval } from '@shared/billing/PlanIntervalGuard';
import {
  cancelSubscription,
  closeSubscriptionDialog,
  loadSubscription,
  openSubscriptionLink,
  openWebSubscriptionPage,
  resumeSubscription,
  startSubscription,
} from '@renderer/cloud/SubscriptionService';
import { CancelStepFocus } from '@renderer/model/CancelStepFocus';
import { LoadState } from '@renderer/model/LoadState';
import { selectCurrentEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { canCloseSubscriptionDialog, resolveSubscriptionControls } from './SubscriptionDialogRule';
import {
  LINK_ERROR_MESSAGE,
  describeBetaNotice,
  describeBillingError,
  describeCardIssuer,
  describeCancelConfirmation,
  describeCheckoutUnavailable,
  describePlanInterval,
  describeSubscriptionNotice,
  describeSubscriptionPeriod,
  describeSubscriptionStatus,
  readCardSuffix,
} from './SubscriptionDisplay';
import { useCancelStepFocus } from './useCancelStepFocus';

const PLAN_INTERVALS = [PlanInterval.MONTH, PlanInterval.YEAR];
const PHONE_INVALID_MESSAGE = '휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)';

/** 요금제 선택지 (금액은 BillingPricing — 서버와 같은 값을 테스트로 묶는다) */
const PLAN_OPTIONS = PLAN_INTERVALS.map((interval) => ({
  interval,
  label: describePlanInterval(interval),
  price: formatWon(resolvePrice(interval)),
  unit: interval === PlanInterval.MONTH ? '/월' : '/년',
}));

/**
 * 구독 화면(대화상자): 요금제 선택·구독·해지(확인 단계)·재개·새로 고침·약관 링크.
 * 데스크탑은 읽기 전용 — 상태와 "웹에서 관리"·새로 고침만 보인다.
 */
export const useSubscriptionState = () => {
  const isOpen = useSubscriptionStore((state) => state.isDialogOpen);
  const loadState = useSubscriptionStore((state) => state.loadState);
  const isRefreshing = useSubscriptionStore((state) => state.isRefreshing);
  const subscription = useSubscriptionStore((state) => state.subscription);
  const isBetaOpen = useSubscriptionStore((state) => state.isBetaOpen);
  const clockMs = useSubscriptionStore((state) => state.clockMs);
  const pendingAction = useSubscriptionStore((state) => state.pendingAction);
  const errorCode = useSubscriptionStore((state) => state.errorCode);
  const hasLinkError = useSubscriptionStore((state) => state.hasLinkError);
  const notice = useSubscriptionStore((state) => state.notice);
  const [selectedInterval, setSelectedInterval] = useState(PlanInterval.MONTH);
  const [isConfirmingCancel, setConfirmingCancel] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [isPhoneTouched, setPhoneTouched] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const keepButtonRef = useRef<HTMLButtonElement>(null);
  // 플랫폼이 빌드 시 정한 값이라 바뀌지 않는다
  const checkout = useMemo(() => window.hike.getBillingCheckout(), []);
  const termsUrl = useMemo(() => window.hike.getTermsUrl(), []);
  const privacyUrl = useMemo(() => window.hike.getPrivacyPolicyUrl(), []);
  const focusRefs = useMemo(
    () => ({
      [CancelStepFocus.KEEP_BUTTON]: keepButtonRef,
      [CancelStepFocus.CANCEL_BUTTON]: cancelButtonRef,
      [CancelStepFocus.DIALOG]: dialogRef,
    }),
    [],
  );
  // 셀렉터가 매번 새 객체를 돌려주지 않게 읽은 값으로 계산한다
  const entitlement = useMemo(
    () => selectCurrentEntitlement({ loadState, subscription, isBetaOpen }, clockMs),
    [loadState, subscription, isBetaOpen, clockMs],
  );
  const controls = resolveSubscriptionControls({ checkout, loadState, subscription, nowMs: clockMs });
  const canClose = canCloseSubscriptionDialog(pendingAction);
  const isBusy = pendingAction !== null;
  const cancelConfirmation = describeCancelConfirmation(subscription?.status ?? null);
  // 결제창을 앱 안에서 여는 웹만 휴대폰 번호를 받는다 (데스크탑은 웹 구독 화면으로 보낸다)
  const isPhoneRequired = checkout.mode === BillingCheckoutMode.IN_APP;
  const customerPhone = normalizeCustomerPhone(phoneInput);

  useCancelStepFocus(isConfirmingCancel, isBusy, focusRefs);

  const handleClose = useCallback(() => {
    if (!canCloseSubscriptionDialog(useSubscriptionStore.getState().pendingAction)) {
      return;
    }

    setConfirmingCancel(false);
    closeSubscriptionDialog();
  }, []);

  const handleSelectInterval = (event: ChangeEvent<HTMLInputElement>) => {
    if (isPlanInterval(event.target.value)) {
      setSelectedInterval(event.target.value);
    }
  };

  const handleChangePhone = (event: ChangeEvent<HTMLInputElement>) => {
    setPhoneInput(event.target.value);
  };

  const handleBlurPhone = () => {
    setPhoneTouched(true);
  };

  const handleSubscribe = () => {
    if (isPhoneRequired && customerPhone === null) {
      setPhoneTouched(true);

      return;
    }

    void startSubscription(selectedInterval, window.hike, isPhoneRequired ? customerPhone : null);
  };

  const handleOpenWeb = () => {
    void openWebSubscriptionPage(window.hike);
  };

  const handleCancelRequest = () => {
    setConfirmingCancel(true);
  };

  const handleCancelDismiss = () => {
    setConfirmingCancel(false);
  };

  const handleCancelConfirm = () => {
    setConfirmingCancel(false);
    void cancelSubscription();
  };

  const handleResume = () => {
    void resumeSubscription();
  };

  const handleRefresh = () => {
    void loadSubscription();
  };

  const handleOpenTerms = () => {
    void openSubscriptionLink(termsUrl, window.hike);
  };

  const handleOpenPrivacy = () => {
    void openSubscriptionLink(privacyUrl, window.hike);
  };

  return {
    isOpen,
    dialogRef,
    closeButtonRef,
    cancelButtonRef,
    keepButtonRef,
    canClose,
    isLoading: loadState === LoadState.IDLE || loadState === LoadState.LOADING,
    isLoadFailed: loadState === LoadState.ERROR,
    isRefreshing,
    isBusy,
    pendingAction,
    isSubscriber: entitlement.isSubscriber,
    betaNotice: describeBetaNotice(entitlement.isBetaOpen),
    statusLabel: subscription ? describeSubscriptionStatus(subscription.status) : null,
    planLabel: subscription ? describePlanInterval(subscription.planInterval) : null,
    periodText: subscription ? describeSubscriptionPeriod(subscription, entitlement) : null,
    cardSuffix: readCardSuffix(subscription?.cardNumberMasked ?? null),
    cardLabel: describeCardIssuer(subscription?.cardIssuerCode ?? null),
    ...controls,
    isConfirmingCancel,
    cancelConfirmMessage: cancelConfirmation.message,
    cancelConfirmLabel: cancelConfirmation.confirmLabel,
    planOptions: PLAN_OPTIONS,
    selectedInterval,
    isPhoneRequired,
    phoneInput,
    phoneErrorMessage: isPhoneTouched && customerPhone === null ? PHONE_INVALID_MESSAGE : null,
    checkoutUnavailableMessage: describeCheckoutUnavailable(checkout),
    errorMessage: describeBillingError(errorCode),
    linkErrorMessage: hasLinkError ? LINK_ERROR_MESSAGE : null,
    noticeMessage: notice === null ? null : describeSubscriptionNotice(notice),
    hasTermsLink: termsUrl !== null,
    hasPrivacyLink: privacyUrl !== null,
    handleClose,
    handleSelectInterval,
    handleChangePhone,
    handleBlurPhone,
    handleSubscribe,
    handleOpenWeb,
    handleCancelRequest,
    handleCancelDismiss,
    handleCancelConfirm,
    handleResume,
    handleRefresh,
    handleOpenTerms,
    handleOpenPrivacy,
  };
};
