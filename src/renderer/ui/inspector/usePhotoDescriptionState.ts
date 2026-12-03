import { useState } from 'react';

/** 이 길이(자)를 넘는 설명만 접고 펼치기를 제공한다 */
const CLAMP_THRESHOLD = 140;

export const usePhotoDescriptionState = (text: string) => {
  const [isExpanded, setExpanded] = useState(false);
  const isClampable = text.length > CLAMP_THRESHOLD;

  const handleToggle = () => {
    setExpanded((value) => !value);
  };

  return { isExpanded, isClampable, handleToggle };
};
