import { LoadState } from '@renderer/model/LoadState';

export const SUBSCRIPTION_PLUS_LABEL = 'Trail Studio Plus 이용 중';
export const SUBSCRIPTION_FREE_LABEL = '무료';
export const SUBSCRIPTION_CHECKING_LABEL = '확인 중';
/** 비로그인 (구독 상태는 로그인 뒤에 읽는다 — F12-A) */
export const SUBSCRIPTION_SIGNED_OUT_LABEL = '로그인하면 확인할 수 있습니다';

/**
 * 설정 탭의 구독 상태 문구 (읽기 전용 — 결제·외부 결제 안내 없음).
 * 아직 읽지 않았거나 처음 읽는 중이면 "확인 중", 읽기에 실패하면 엔타이틀먼트 셀렉터와 같이 무료로 본다.
 */
export const describeSubscriptionLabel = (loadState: LoadState, isSubscriber: boolean): string => {
  if (loadState === LoadState.IDLE || loadState === LoadState.LOADING) {
    return SUBSCRIPTION_CHECKING_LABEL;
  }

  return isSubscriber ? SUBSCRIPTION_PLUS_LABEL : SUBSCRIPTION_FREE_LABEL;
};
