import type { RefObject } from 'react';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { WEB_MANAGE_NOTICE } from './SubscriptionDisplay';

interface Props {
  isReadOnly: boolean;
  canCancel: boolean;
  canResume: boolean;
  isBusy: boolean;
  pendingAction: SubscriptionAction | null;
  isConfirmingCancel: boolean;
  cancelConfirmMessage: string;
  cancelConfirmLabel: string;
  /** 데스크탑에서 웹 구독 화면을 열 수 없을 때의 안내 (열 수 있으면 null) */
  webUnavailableMessage: string | null;
  cancelButtonRef: RefObject<HTMLButtonElement | null>;
  keepButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenWeb: () => void;
  onCancelRequest: () => void;
  onCancelDismiss: () => void;
  onCancelConfirm: () => void;
  onResume: () => void;
}

/** 구독 관리: 웹은 해지(확인 단계)·재개, 데스크탑(읽기 전용)은 "웹에서 관리" */
export const SubscriptionManageView = ({
  isReadOnly,
  canCancel,
  canResume,
  isBusy,
  pendingAction,
  isConfirmingCancel,
  cancelConfirmMessage,
  cancelConfirmLabel,
  webUnavailableMessage,
  cancelButtonRef,
  keepButtonRef,
  onOpenWeb,
  onCancelRequest,
  onCancelDismiss,
  onCancelConfirm,
  onResume,
}: Props) => {
  if (isReadOnly) {
    return (
      <section className="subscription-manage" aria-label="웹에서 관리">
        <p className="subscription-manage__text">{WEB_MANAGE_NOTICE}</p>
        {webUnavailableMessage ? (
          <p className="subscription-plans__unavailable" role="status">
            {webUnavailableMessage}
          </p>
        ) : (
          <div>
            <button type="button" className="btn btn--primary" onClick={onOpenWeb} disabled={isBusy}>
              <IconView name={IconName.EXPORT} size={11} />
              {pendingAction === SubscriptionAction.OPEN_WEB ? '여는 중…' : '웹에서 관리'}
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <>
      {canCancel ? (
        <section className="subscription-manage" aria-label="해지">
          {isConfirmingCancel ? (
            <>
              <p className="subscription-manage__text" role="alert">
                {cancelConfirmMessage}
              </p>
              <div className="button-row">
                <button type="button" className="btn btn--danger" onClick={onCancelConfirm} disabled={isBusy}>
                  {cancelConfirmLabel}
                </button>
                <button ref={keepButtonRef} type="button" className="btn" onClick={onCancelDismiss}>
                  계속 구독
                </button>
              </div>
            </>
          ) : (
            <button
              ref={cancelButtonRef}
              type="button"
              className="btn btn--danger"
              onClick={onCancelRequest}
              disabled={isBusy}
            >
              {pendingAction === SubscriptionAction.CANCEL ? '해지하는 중…' : '구독 해지'}
            </button>
          )}
        </section>
      ) : null}

      {canResume ? (
        <section className="subscription-manage" aria-label="구독 재개">
          <p className="subscription-manage__text">해지를 취소하면 다음 결제일에 다시 자동으로 결제됩니다.</p>
          <div>
            <button type="button" className="btn btn--primary" onClick={onResume} disabled={isBusy}>
              {pendingAction === SubscriptionAction.RESUME ? '재개하는 중…' : '구독 재개'}
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
};
