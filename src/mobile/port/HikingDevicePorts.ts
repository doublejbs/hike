import type { HapticsPort } from './HapticsPort';
import type { KeepAwakePort } from './KeepAwakePort';
import type { LocationPort } from './LocationPort';

/** 계획 상세(현재 위치 화면)가 쓰는 기기 기능 묶음 (셸이 한 번 만들어 계획 상세에 주입한다) */
export interface HikingDevicePorts {
  location: LocationPort;
  haptics: HapticsPort;
  keepAwake: KeepAwakePort;
}
