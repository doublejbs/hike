import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor 앱 설정 (docs/MobileSpec.md 11.1·11.2).
 * appId·appName은 서비스 이름 Trail Studio를 따른다 (F23).
 * webDir은 `npm run build:mobile`(vite.mobile.config.ts)의 출력이다.
 */
const config: CapacitorConfig = {
  appId: 'app.trailstudio',
  appName: 'Trail Studio',
  webDir: 'dist-mobile',
};

export default config;
