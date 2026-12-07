/** 진동 포트 (실제 앱: @capacitor/haptics — HapticsAdapter) */
export interface HapticsPort {
  /** 경고 알림 진동 1회 (경로 이탈) */
  vibrateWarning: () => Promise<void>;
}
