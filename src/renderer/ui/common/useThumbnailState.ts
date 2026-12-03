import { useState } from 'react';

/** 썸네일 로드 실패 상태. 실패한 URL을 기억하므로 URL이 바뀌면 자동으로 다시 시도한다 */
export const useThumbnailState = (url: string) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const handleError = () => {
    setFailedUrl(url);
  };

  return { isFailed: failedUrl === url, handleError };
};
