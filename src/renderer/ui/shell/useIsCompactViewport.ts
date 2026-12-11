import { useSyncExternalStore } from 'react';
import { COMPACT_MEDIA_QUERY } from '@renderer/util/CompactViewport';

const readMediaQuery = (): MediaQueryList | null => {
  try {
    return window.matchMedia(COMPACT_MEDIA_QUERY);
  } catch {
    return null;
  }
};

const subscribe = (onChange: () => void): (() => void) => {
  const query = readMediaQuery();

  if (!query) {
    return () => undefined;
  }

  query.addEventListener('change', onChange);

  return () => {
    query.removeEventListener('change', onChange);
  };
};

const getSnapshot = (): boolean => readMediaQuery()?.matches ?? false;

/** 좁은 화면(F33)인지. 너비가 바뀌면 다시 그린다 */
export const useIsCompactViewport = (): boolean => useSyncExternalStore(subscribe, getSnapshot, () => false);
