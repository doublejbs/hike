import { useSyncExternalStore } from 'react';

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);

  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

/** navigator.onLine (모르면 온라인으로 본다) */
const getSnapshot = (): boolean => navigator.onLine !== false;

/** 기기가 온라인인지 — online/offline 이벤트로 바뀐다 (docs/MobileSpec.md 17.6) */
export const useOnlineStatus = (): boolean => useSyncExternalStore(subscribe, getSnapshot, () => true);
