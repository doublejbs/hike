import { KeepAwake } from '@capacitor-community/keep-awake';
import type { KeepAwakePort } from './port/KeepAwakePort';

/** 실패해도 계획 상세(현재 위치 화면)는 계속된다 (지원하지 않는 기기·웹) */
const ignoreFailure = async (task: () => Promise<void>): Promise<void> => {
  try {
    await task();
  } catch {
    // 화면 꺼짐 방지는 보조 기능이다
  }
};

/** @capacitor-community/keep-awake로 만든 KeepAwakePort */
export const createKeepAwakeAdapter = (): KeepAwakePort => ({
  keepAwake: () => ignoreFailure(() => KeepAwake.keepAwake()),
  allowSleep: () => ignoreFailure(() => KeepAwake.allowSleep()),
});
