import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor 앱 설정 (docs/MobileSpec.md 11.1·11.2).
 * appId·appName은 임시값이다 — 앱 이름이 정해지면 바꾼다.
 * webDir은 `npm run build:mobile`(vite.mobile.config.ts)의 출력이다.
 */
const config: CapacitorConfig = {
  appId: 'com.ridgeline.app',
  appName: 'Ridgeline',
  webDir: 'dist-mobile',
};

export default config;
