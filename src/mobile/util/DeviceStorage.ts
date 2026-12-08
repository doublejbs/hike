/** 기기 저장소 읽기·쓰기에 쓰는 모양 (실제 앱: localStorage, 테스트: 대역) */
export type DeviceStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** 앱의 localStorage. 쓸 수 없으면 null (저장 없이 기본값으로 동작) */
export const getDeviceStorage = (): DeviceStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
