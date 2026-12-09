import { useEffect } from 'react';
import { onGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { discardPlanSharePending, readPlanSharePendingStorage } from '@renderer/cloud/PlanSharePending';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { openPlanShareFromLocation, refreshCurrentPlanShare } from '@renderer/service/PlanShareService';
import { useAccountStore } from '@renderer/state/AccountStore';

/** 주소의 공유 링크를 읽어(주소에서는 곧바로 지운다) 있으면 연다. hashchange면 작성 중인 경로가 있을 때 먼저 묻는다 */
const openLinkFromLocation = (isInitial: boolean): void => {
  void openPlanShareFromLocation({
    getCurrentUrl: () => window.location.href,
    replaceUrl: (url) => window.history.replaceState(window.history.state, '', url),
    storage: readPlanSharePendingStorage(),
    isSignedIn: useAccountStore.getState().status === AccountStatus.SIGNED_IN,
    isInitial,
    confirmReplace: (message) => window.confirm(message),
  });
};

/**
 * 계획 공유 링크 열기 (F31, 웹만): 본 화면이 마운트될 때(세션 확인 뒤)와 hashchange 때 `#share=`를 읽어 연다.
 * 비로그인 → 로그인 전환(본 화면 유지)이면 로그인 표지를 지우고 지금 연 공유 링크의 권한만 갱신한다(자동 편집자 등록 없음).
 * 데스크탑·모바일은 링크를 열지 않는다(canOpenPlanShareLinks false).
 */
export const usePlanShareLink = () => {
  useEffect(() => {
    if (!window.hike.canOpenPlanShareLinks()) {
      return undefined;
    }

    openLinkFromLocation(true);

    const handleHashChange = () => {
      openLinkFromLocation(false);
    };

    window.addEventListener('hashchange', handleHashChange);

    const offGuestSignIn = onGuestSignIn(() => {
      discardPlanSharePending(readPlanSharePendingStorage());
      void refreshCurrentPlanShare();
    });

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      offGuestSignIn();
    };
  }, []);
};
