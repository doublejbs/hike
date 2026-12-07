import type { HapticsPort } from './HapticsPort';
import type { KeepAwakePort } from './KeepAwakePort';
import type { LocationPort } from './LocationPort';

/** 산행 화면이 쓰는 기기 기능 묶음 (셸이 한 번 만들어 산행 화면에 주입한다) */
export interface HikingDevicePorts {
  location: LocationPort;
  haptics: HapticsPort;
  keepAwake: KeepAwakePort;
}
