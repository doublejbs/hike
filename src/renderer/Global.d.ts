import type { HikeApi } from '@shared/ipc/HikeApi';

declare global {
  interface Window {
    /** 데이터 API. 데스크탑은 preload가 contextBridge로, 웹은 WebRenderer가 시작 시 주입한다 */
    hike: HikeApi;
  }
}
