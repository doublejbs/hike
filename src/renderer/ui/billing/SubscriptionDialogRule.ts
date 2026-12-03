/** 구독 대화상자의 판단 로직 (훅·뷰와 떼어 node 환경에서 테스트한다) */
import type { BillingCheckout } from '@shared/billing/BillingCheckout';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { canCancelSubscription, canResumeSubscription, canStartSubscription } from '@shared/billing/Entitlement';
import type { Subscription } from '@shared/billing/Subscription';
import { CancelStepFocus } from '@renderer/model/CancelStepFocus';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';

/** 결제 확정(billing-confirm) 중에는 닫을 수 없다 (Esc·배경 클릭·닫기 버튼) */
export const canCloseSubscriptionDialog = (pendingAction: SubscriptionAction | null): boolean =>
  pendingAction !== SubscriptionAction.CONFIRM;

interface CancelStepFocusInput {
  isConfirming: boolean;
  /** "구독 해지" 버튼이 화면에 있는지 */
  hasCancelButton: boolean;
  /** 작업 중이라 버튼이 막혔는지 */
  isBusy: boolean;
}

/** 해지 확인 단계 진입 → "계속 구독", 벗어나면 → "구독 해지"(없거나 막혔으면 대화상자) */
export const resolveCancelStepFocus = ({ isConfirming, hasCancelButton, isBusy }: CancelStepFocusInput): CancelStepFocus => {
  if (isConfirming) {
    return CancelStepFocus.KEEP_BUTTON;
  }

  return hasCancelButton && !isBusy ? CancelStepFocus.CANCEL_BUTTON : CancelStepFocus.DIALOG;
};

interface SubscriptionControlsInput {
  checkout: BillingCheckout;
  loadState: LoadState;
  subscription: Subscription | null;
  nowMs: number;
}

/** 구독 화면에 보일 조작 */
export interface SubscriptionControls {
  /** 데스크탑: 구독 상태를 읽기만 하고 "웹에서 관리"로 보낸다 (결제 함수를 부르지 않는다) */
  isReadOnly: boolean;
  canSubscribe: boolean;
  canCancel: boolean;
  canResume: boolean;
}

/**
 * 행 상태로 정한다 (구독자 판정이 아니라): 구독하기는 구독 없음·EXPIRED·기간 끝난 CANCELED, 해지는 ACTIVE·PAST_DUE,
 * 재개는 기간 남은 CANCELED. 데스크탑은 모두 false. 상태를 읽지 못했으면 아무 조작도 보이지 않는다.
 */
export const resolveSubscriptionControls = ({
  checkout,
  loadState,
  subscription,
  nowMs,
}: SubscriptionControlsInput): SubscriptionControls => {
  const isReadOnly = checkout.mode === BillingCheckoutMode.EXTERNAL_SITE;

  if (isReadOnly || loadState !== LoadState.READY) {
    return { isReadOnly, canSubscribe: false, canCancel: false, canResume: false };
  }

  return {
    isReadOnly,
    canSubscribe: canStartSubscription(subscription, nowMs),
    canCancel: canCancelSubscription(subscription),
    canResume: canResumeSubscription(subscription, nowMs),
  };
};
