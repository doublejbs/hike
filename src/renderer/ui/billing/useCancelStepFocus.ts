import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { CancelStepFocus } from '@renderer/model/CancelStepFocus';
import { resolveCancelStepFocus } from './SubscriptionDialogRule';

/**
 * 해지 확인 단계에 들어가면 "계속 구독"으로, 벗어나면 "구독 해지"(없거나 막혔으면 대화상자)로 포커스를 옮긴다.
 * 처음 그릴 때는 옮기지 않는다 (대화상자 포커스는 useDialogFocus가 맡는다).
 */
export const useCancelStepFocus = (
  isConfirming: boolean,
  isBusy: boolean,
  refs: Record<CancelStepFocus, RefObject<HTMLElement | null>>,
) => {
  const previousRef = useRef(isConfirming);

  useEffect(() => {
    if (previousRef.current === isConfirming) {
      return;
    }

    previousRef.current = isConfirming;

    const target = resolveCancelStepFocus({
      isConfirming,
      hasCancelButton: refs[CancelStepFocus.CANCEL_BUTTON].current !== null,
      isBusy,
    });

    refs[target].current?.focus();
  }, [isConfirming, isBusy, refs]);
};
