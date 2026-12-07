import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';

/**
 * Android 하드웨어 뒤로 버튼 (@capacitor/app backButton). 리스너가 있으면 Capacitor 기본 동작(WebView 뒤로·앱 종료)은 꺼진다.
 * 리스너는 마운트 동안 한 번만 등록하고 최신 처리 함수를 ref로 부른다. iOS·웹에서는 이벤트가 오지 않는다.
 */
export const useMobileBackButton = (onBack: () => void): void => {
  const onBackRef = useRef(onBack);

  useEffect(() => {
    onBackRef.current = onBack;
  });

  useEffect(() => {
    let isCancelled = false;
    let handle: PluginListenerHandle | null = null;

    const register = async () => {
      try {
        const registered = await App.addListener('backButton', () => {
          onBackRef.current();
        });

        if (isCancelled) {
          await registered.remove();

          return;
        }

        handle = registered;
      } catch {
        // 뒤로 버튼 이벤트가 없는 환경
      }
    };

    void register();

    return () => {
      isCancelled = true;

      if (handle !== null) {
        void handle.remove();
      }
    };
  }, []);
};
