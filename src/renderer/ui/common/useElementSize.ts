import type { RefObject } from 'react';
import { useEffect, useState } from 'react';

interface ElementSize {
  width: number;
  height: number;
}

/** ResizeObserver로 요소 크기를 추적한다 */
export const useElementSize = (ref: RefObject<HTMLElement | null>): ElementSize => {
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;

    if (!element) {
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;

      if (rect) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [ref]);

  return size;
};
