import type { MouseEvent } from 'react';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { SubscriptionFooterView } from './SubscriptionFooterView';
import { SubscriptionManageView } from './SubscriptionManageView';
import { SubscriptionPlanPickerView } from './SubscriptionPlanPickerView';
import { SubscriptionStatusView } from './SubscriptionStatusView';
import { useDialogFocus } from './useDialogFocus';
import { useSubscriptionState } from './useSubscriptionState';

const TITLE_ID = 'subscription-dialog-title';
const DESCRIPTION_ID = 'subscription-dialog-description';

/** 구독 관리 대화상자 (Trail Studio Plus): 상태·요금제·구독/해지/재개(웹)·웹에서 관리(데스크탑)·새로 고침·약관 */
export const SubscriptionView = () => {
  const state = useSubscriptionState();

  useDialogFocus(state.isOpen, state.dialogRef, state.closeButtonRef, state.handleClose, state.canClose);

  if (!state.isOpen) {
    return null;
  }

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      state.handleClose();
    }
  };

  return (
    <div className="modal-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={state.dialogRef}
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        aria-describedby={DESCRIPTION_ID}
        tabIndex={-1}
      >
        <header className="subscription-dialog__header">
          <h2 className="subscription-dialog__title" id={TITLE_ID}>
            Trail Studio Plus 구독 관리
          </h2>
          <button
            ref={state.closeButtonRef}
            type="button"
            className="icon-btn"
            aria-label="구독 화면 닫기"
            onClick={state.handleClose}
            disabled={!state.canClose}
          >
            <IconView name={IconName.CLOSE} size={12} />
          </button>
        </header>
        <div className="subscription-dialog__body">
          <p className="subscription-dialog__intro" id={DESCRIPTION_ID}>
            {PLUS_SUMMARY_MESSAGE}
          </p>

          {state.noticeMessage ? (
            <p className="subscription-message" role="status">
              {state.noticeMessage}
            </p>
          ) : null}
          {state.errorMessage ? (
            <p className="subscription-message subscription-message--danger" role="alert">
              {state.errorMessage}
            </p>
          ) : null}
          {state.linkErrorMessage ? (
            <p className="subscription-message subscription-message--danger" role="alert">
              {state.linkErrorMessage}
            </p>
          ) : null}
          {state.pendingAction === SubscriptionAction.CONFIRM ? (
            <p className="subscription-message" role="status">
              결제를 확인하고 있습니다. 창을 닫지 말고 잠시 기다려 주세요…
            </p>
          ) : null}

          <SubscriptionStatusView
            isLoading={state.isLoading}
            isLoadFailed={state.isLoadFailed}
            isSubscriber={state.isSubscriber}
            betaNotice={state.betaNotice}
            statusLabel={state.statusLabel}
            planLabel={state.planLabel}
            periodText={state.periodText}
            cardSuffix={state.cardSuffix}
            cardLabel={state.cardLabel}
            isRefreshing={state.isRefreshing}
            onRefresh={state.handleRefresh}
          />

          <div className="subscription-dialog__actions" aria-busy={state.isBusy}>
            {state.canSubscribe ? (
              <SubscriptionPlanPickerView
                planOptions={state.planOptions}
                selectedInterval={state.selectedInterval}
                isBusy={state.isBusy}
                isSubscribing={state.pendingAction === SubscriptionAction.SUBSCRIBE}
                unavailableMessage={state.checkoutUnavailableMessage}
                isPhoneRequired={state.isPhoneRequired}
                phoneInput={state.phoneInput}
                phoneErrorMessage={state.phoneErrorMessage}
                onSelectInterval={state.handleSelectInterval}
                onChangePhone={state.handleChangePhone}
                onBlurPhone={state.handleBlurPhone}
                onSubscribe={state.handleSubscribe}
              />
            ) : null}

            <SubscriptionManageView
              isReadOnly={state.isReadOnly}
              canCancel={state.canCancel}
              canResume={state.canResume}
              isBusy={state.isBusy}
              pendingAction={state.pendingAction}
              isConfirmingCancel={state.isConfirmingCancel}
              cancelConfirmMessage={state.cancelConfirmMessage}
              cancelConfirmLabel={state.cancelConfirmLabel}
              webUnavailableMessage={state.checkoutUnavailableMessage}
              cancelButtonRef={state.cancelButtonRef}
              keepButtonRef={state.keepButtonRef}
              onOpenWeb={state.handleOpenWeb}
              onCancelRequest={state.handleCancelRequest}
              onCancelDismiss={state.handleCancelDismiss}
              onCancelConfirm={state.handleCancelConfirm}
              onResume={state.handleResume}
            />
          </div>
        </div>
        <SubscriptionFooterView
          hasTermsLink={state.hasTermsLink}
          hasPrivacyLink={state.hasPrivacyLink}
          onOpenTerms={state.handleOpenTerms}
          onOpenPrivacy={state.handleOpenPrivacy}
        />
      </div>
    </div>
  );
};
