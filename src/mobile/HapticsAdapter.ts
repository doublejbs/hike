import { Haptics, NotificationType } from '@capacitor/haptics';
import type { HapticsPort } from './port/HapticsPort';

/** @capacitor/haptics로 만든 HapticsPort (진동을 못 해도 산행 화면은 계속된다) */
export const createHapticsAdapter = (): HapticsPort => ({
  vibrateWarning: async () => {
    try {
      await Haptics.notification({ type: NotificationType.Warning });
    } catch {
      // 진동을 지원하지 않는 기기·웹
    }
  },
});
