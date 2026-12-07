/** 화면 꺼짐 방지 포트 (실제 앱: @capacitor-community/keep-awake — KeepAwakeAdapter) */
export interface KeepAwakePort {
  /** 화면이 꺼지지 않게 한다 */
  keepAwake: () => Promise<void>;
  /** 화면 꺼짐을 다시 허용한다 */
  allowSleep: () => Promise<void>;
}
