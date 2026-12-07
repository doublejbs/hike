const SHARE_CANCELLED_PATTERN = /share cancell?ed/i;

/** 공유 시트를 닫았을 때 @capacitor/share가 reject 하는 "Share canceled" 오류인지 */
export const isShareCancelledError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('message' in error)) {
    return false;
  }

  const { message } = error;

  return typeof message === 'string' && SHARE_CANCELLED_PATTERN.test(message);
};
