import './style/MobilePlatform.css';
import { showStartupMessage } from '@web/StartupMessage';
import { createMobileHikeApi } from './MobileHikeApi';

const STARTUP_FAILED_MESSAGE = '앱을 시작하지 못했습니다. 앱을 완전히 닫았다가 다시 열어 주세요.';

/**
 * 모바일 진입점: 모바일 구현 HikeApi를 window.hike로 주입한 뒤 모바일 앱(MobileAppRoot — 스타일·MobileApp 렌더)을 불러온다.
 * 앱 게이트가 마운트 즉시 window.hike를 쓰므로 주입이 끝난 다음에 동적으로 불러온다 (웹 진입점과 같은 순서).
 */
const startMobileApp = async (): Promise<void> => {
  try {
    window.hike = await createMobileHikeApi();

    const { startAnalytics } = await import('@renderer/analytics/AnalyticsService');
    const { AnalyticsPlatform } = await import('@renderer/analytics/AnalyticsPlatform');

    startAnalytics(AnalyticsPlatform.APP);
    await import('./MobileAppRoot');
  } catch (error) {
    console.error('[RIDGELINE] 모바일 앱을 시작하지 못했습니다.', error);
    showStartupMessage(STARTUP_FAILED_MESSAGE);
  }
};

void startMobileApp();
