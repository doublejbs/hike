import { BillingErrorCode } from '@shared/billing/BillingErrorCode';

/** 계정 삭제 확인 창 문구 (F35) */
export const ACCOUNT_DELETE_TITLE = '계정 삭제';
export const ACCOUNT_DELETE_ITEMS = [
  '저장한 계획, 공유 링크, 즐겨찾기, 현장 제보가 모두 지워지고 되돌릴 수 없습니다.',
  'Plus를 구독 중이면 다음 결제가 멈추고 남은 이용 기간도 함께 끝납니다. 환불은 이용약관의 환불 기준을 따릅니다.',
  '결제 기록은 관련 법령에 따라 계정과 분리해 정해진 기간 동안 보관합니다.',
];
export const ACCOUNT_DELETE_DONE_MESSAGE = '계정을 삭제했습니다.';

/** 삭제 실패 안내: 네트워크·로그인 만료만 구분하고 나머지는 잠시 뒤 다시 (순수 함수) */
export const describeAccountDeleteError = (code: BillingErrorCode): string => {
  if (code === BillingErrorCode.NETWORK) {
    return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
  }

  if (code === BillingErrorCode.UNAUTHORIZED) {
    return '로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.';
  }

  return '계정을 삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
};
