import { useEffect } from 'react';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { refreshSubscriptionOnFocus } from '@renderer/cloud/SubscriptionService';

/**
 * 데스크탑(웹 구독 화면을 브라우저로 여는 방식): 창이 다시 포커스를 받으면 구독 상태를 다시 읽는다.
 * 과도한 호출을 막기 위해 SubscriptionService가 최소 간격을 둔다.
 */
export const useSubscriptionFocusRefresh = () => {
  useEffect(() => {
    if (window.hike.getBillingCheckout().mode !== BillingCheckoutMode.EXTERNAL_SITE) {
      return undefined;
    }

    const handleFocus = () => {
      void refreshSubscriptionOnFocus();
    };

    window.addEventListener('focus', handleFocus);

    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, []);
};
