import { useState } from 'react';
import { LoadState } from '@renderer/model/LoadState';

/** 썸네일 로드 상태. 사진이 바뀌면 컴포넌트 key로 초기화한다 */
export const usePhotoPreviewState = () => {
  const [imageState, setImageState] = useState(LoadState.LOADING);

  const handleImageLoad = () => {
    setImageState(LoadState.READY);
  };

  const handleImageError = () => {
    setImageState(LoadState.ERROR);
  };

  return { imageState, handleImageLoad, handleImageError };
};
