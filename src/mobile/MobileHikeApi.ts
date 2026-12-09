import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { getCloudOrigin } from '@renderer/cloud/CloudEnv';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { WEB_OVERPASS_ENDPOINTS } from '@shared/service/DataEndpoints';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';
import { validateHttpsUrl } from '@shared/validation/InputValidator';
import { BROWSER_HTTP_ADAPTER } from '@web/BrowserHttpAdapter';
import { openBrowserStorage } from '@web/BrowserStorage';
import { createDeepLinkOAuthAdapter } from './DeepLinkOAuthAdapter';
import { createMobileGpxApi, createMobileReadOnlyBillingApi, createMobileSiteLinks } from './MobileHikeApiParts';
import { createShareFileAdapter } from './ShareFileAdapter';

const STORAGE_FALLBACK_WARNING =
  '[RIDGELINE] IndexedDB를 쓸 수 없어 계획·조회 캐시를 메모리에만 둡니다. 앱을 닫으면 사라집니다.';

/**
 * 모바일(Capacitor)용 HikeApi: 웹과 같은 공용 게이트웨이(fetch·IndexedDB)에
 * 딥링크 로그인(로그인 시트 + trailstudio://auth/callback), 읽기 전용 결제, 공유 시트 GPX 내보내기(가져오기는 미지원), 앱 안 브라우저 시트(Browser.open) 외부 링크를 더한다.
 * 국내 등산로 타일·개인정보처리방침·이용약관 주소는 VITE_PUBLIC_SITE_URL로 만든다 (docs/MobileSpec.md 11.3).
 */
export const createMobileHikeApi = async (): Promise<HikeApi> => {
  const { cache, plans } = await openBrowserStorage(STORAGE_FALLBACK_WARNING);
  const siteLinks = createMobileSiteLinks(import.meta.env.VITE_PUBLIC_SITE_URL);
  const gateway = createHikeDataGateway({
    http: BROWSER_HTTP_ADAPTER,
    cache,
    plans,
    overpassEndpoints: WEB_OVERPASS_ENDPOINTS,
    trailTileBaseUrl: siteLinks.trailTileBaseUrl,
  });

  const oauth = createDeepLinkOAuthAdapter({
    supabaseOrigin: getCloudOrigin(),
    openBrowser: async (url) => {
      await Browser.open({ url, presentationStyle: 'popover' });
    },
    closeBrowser: async () => {
      await Browser.close();
    },
    addUrlOpenListener: async (handler) => App.addListener('appUrlOpen', (event) => handler(event.url)),
    addBrowserFinishedListener: async (handler) => Browser.addListener('browserFinished', handler),
  });

  return {
    ...gateway,
    ...oauth,
    ...createMobileReadOnlyBillingApi(),
    ...createMobileGpxApi(createShareFileAdapter()),
    openExternal: async (url) => {
      // 데스크탑·웹과 같은 검증기(https만, 2048자 이하, 사용자 정보 없음)를 통과한 링크만 연다
      await Browser.open({ url: validateHttpsUrl(url) });
    },
    getPrivacyPolicyUrl: siteLinks.getPrivacyPolicyUrl,
    getTermsUrl: siteLinks.getTermsUrl,
    // 계획 공유 링크(F31)는 모바일 범위 밖
    getPlanShareBaseUrl: () => null,
    canOpenPlanShareLinks: () => false,
  };
};
