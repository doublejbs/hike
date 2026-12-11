import { getCloudOrigin } from '@renderer/cloud/CloudEnv';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { WEB_OVERPASS_ENDPOINTS } from '@shared/service/DataEndpoints';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';
import { resolvePagePlanShareBase } from '@shared/share/PlanShareLink';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import {
  resolvePagePrivacyPolicyUrl,
  resolvePageTermsUrl,
  resolvePageTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';
import { BROWSER_HTTP_ADAPTER } from './BrowserHttpAdapter';
import { openBrowserStorage } from './BrowserStorage';
import { openExternalLink } from './ExternalLinkAdapter';
import { exportGpxAsDownload, importGpxFromPicker } from './GpxFileAdapter';
import { createOAuthRedirectAdapter } from './OAuthRedirectAdapter';
import type { PortOneSdkLoader } from './PortOneBillingAdapter';
import { createPortOneBillingAdapter, createScriptPortOneSdkLoader } from './PortOneBillingAdapter';

const STORAGE_FALLBACK_WARNING =
  '[RIDGELINE] IndexedDB를 쓸 수 없어 계획·조회 캐시를 이 탭에만 둡니다. 탭을 닫으면 사라집니다.';

let portOneSdkLoader: PortOneSdkLoader | null = null;

/** 포트원 SDK 로더는 결제를 처음 시작할 때 만든다 (window·document는 그때 읽는다) */
const loadPortOneSdk: PortOneSdkLoader = async () => {
  portOneSdkLoader ??= createScriptPortOneSdkLoader({ document: window.document, scope: window });

  return portOneSdkLoader();
};

/**
 * 웹용 HikeApi: 데스크탑과 같은 공용 게이트웨이(검증·조회·캐시 규칙)에 브라우저 어댑터(fetch·IndexedDB)를 주입하고,
 * GPX는 다운로드·파일 선택, 외부 링크는 새 탭, 로그인은 페이지 리디렉션, 구독 결제는 포트원 결제창으로 대체한다.
 */
export const createWebHikeApi = async (): Promise<HikeApi> => {
  const { cache, plans } = await openBrowserStorage(STORAGE_FALLBACK_WARNING);
  // 국내 등산로는 같은 origin의 정적 타일 (F17). window가 없는 환경이면 Overpass만 쓴다
  const trailTileBaseUrl =
    typeof window === 'undefined' ? null : resolvePageTrailTileBaseUrl(window.location.href);
  const gateway = createHikeDataGateway({
    http: BROWSER_HTTP_ADAPTER,
    cache,
    plans,
    overpassEndpoints: WEB_OVERPASS_ENDPOINTS,
    trailTileBaseUrl,
  });

  const oauth = createOAuthRedirectAdapter({
    getLocation: () => window.location,
    supabaseOrigin: getCloudOrigin(),
  });

  // 포트원 SDK는 결제를 시작할 때만 불러온다
  const billing = createPortOneBillingAdapter({
    storeId: import.meta.env.VITE_PORTONE_STORE_ID,
    channelKey: import.meta.env.VITE_PORTONE_CHANNEL_KEY,
    getLocation: () => window.location,
    loadSdk: loadPortOneSdk,
    createUuid: () => crypto.randomUUID(),
  });

  return {
    ...gateway,
    ...oauth,
    ...billing,
    exportGpx: async (plan) => exportGpxAsDownload(validateRoutePlan(plan)),
    importGpx: async () => importGpxFromPicker(),
    openExternal: async (url) => {
      openExternalLink(url);
    },
    getPrivacyPolicyUrl: () => resolvePagePrivacyPolicyUrl(window.location.href),
    getTermsUrl: () => resolvePageTermsUrl(window.location.href),
    // 공유 링크는 지금 앱 주소 기준 (F31)
    getPlanShareBaseUrl: () => resolvePagePlanShareBase(window.location.href),
    canOpenPlanShareLinks: () => true,
  };
};
