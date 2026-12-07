import { createHapticsAdapter } from './HapticsAdapter';
import { createKeepAwakeAdapter } from './KeepAwakeAdapter';
import { createLocationAdapter } from './LocationAdapter';
import type { HikingDevicePorts } from './port/HikingDevicePorts';

/** 산행 화면용 실제 기기 기능 (Capacitor 플러그인) */
export const createHikingDeviceAdapter = (): HikingDevicePorts => ({
  location: createLocationAdapter(),
  haptics: createHapticsAdapter(),
  keepAwake: createKeepAwakeAdapter(),
});
