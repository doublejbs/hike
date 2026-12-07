import type { CSSProperties } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

/** 지도 버튼이 정보 덩어리 바로 위에 붙도록 넘기는 CSS 변수 (Mobile.css) */
const STACK_HEIGHT_CSS_VAR = '--m-hiking-stack-h';

/**
 * 계획 상세(현재 위치 화면) 하단 정보 덩어리 (docs/MobileSpec.md 12.6): 덩어리 높이(px)를 잰다.
 * 배너가 생기거나 고도 그래프를 접으면 높이가 바뀌므로 ResizeObserver로 따라간다.
 * 지도 버튼 위치(CSS 변수 — stackStyle)와 지도 padding(stackHeight)이 이 값을 쓴다. 재기 전에는 0이고 CSS 기본값을 쓴다.
 */
export const useHikingBottomStackState = () => {
  const stackRef = useRef<HTMLDivElement>(null);
  const [stackHeight, setStackHeight] = useState(0);

  useLayoutEffect(() => {
    const element = stackRef.current;

    if (element === null) {
      return undefined;
    }

    const handleResize = () => {
      setStackHeight(Math.round(element.getBoundingClientRect().height));
    };

    handleResize();

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver(handleResize);

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  const stackStyle = (stackHeight > 0 ? { [STACK_HEIGHT_CSS_VAR]: `${stackHeight}px` } : {}) as CSSProperties;

  return { stackRef, stackHeight, stackStyle };
};
