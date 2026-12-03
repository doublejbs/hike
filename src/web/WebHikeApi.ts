import { getCloudOrigin } from '@renderer/cloud/CloudEnv';
import type { HikeApi } from '@shared/ipc/HikeApi';
import type { CachePort } from '@shared/port/CachePort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { WEB_OVERPASS_ENDPOINTS } from '@shared/service/DataEndpoints';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import {
  resolvePagePrivacyPolicyUrl,
  resolvePageTermsUrl,
  resolvePageTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';
import { BROWSER_HTTP_ADAPTER } from './BrowserHttpAdapter';
import { openExternalLink } from './ExternalLinkAdapter';
import { exportGpxAsDownload, importGpxFromPicker } from './GpxFileAdapter';
import { IndexedDbCache } from './IndexedDbCache';
import { createAppDatabaseConnection } from './IndexedDbConnection';
import { IndexedDbPlanRepository } from './IndexedDbPlanRepository';
import { MemoryCache } from './MemoryCache';
import { MemoryPlanRepository } from './MemoryPlanRepository';
import { createOAuthRedirectAdapter } from './OAuthRedirectAdapter';
import type { TossSdkLoader } from './TossBillingAdapter';
import { createScriptTossSdkLoader, createTossBillingAdapter } from './TossBillingAdapter';

/** 이 시간 안에 IndexedDB가 열리지 않으면(이벤트가 오지 않는 환경·blocked) 메모리 저장소로 시작한다 (ms) */
const DATABASE_OPEN_TIMEOUT_MS = 3_000;

let tossSdkLoader: TossSdkLoader | null = null;

/** 토스 SDK 로더는 결제를 처음 시작할 때 만든다 (window·document는 그때 읽는다) */
const loadTossSdk: TossSdkLoader = async () => {
  tossSdkLoader ??= createScriptTossSdkLoader({ document: window.document, scope: window });

  return tossSdkLoader();
};

interface WebStorage {
  cache: CachePort;
  plans: PlanRepository;
}

/** IndexedDB(계획·캐시 공용 연결)를 열어 보고, 시간 안에 열리지 않거나 쓸 수 없으면 메모리 저장소로 대체한다 */
const openStorage = async (): Promise<WebStorage> => {
  const connection = createAppDatabaseConnection(DATABASE_OPEN_TIMEOUT_MS);

  try {
    await connection.getDatabase();
  } catch {
    console.warn(
      '[RIDGELINE] IndexedDB를 쓸 수 없어 계획·조회 캐시를 이 탭에만 둡니다. 탭을 닫으면 사라집니다.',
    );

    return { cache: new MemoryCache(), plans: new MemoryPlanRepository() };
  }

  const cache = new IndexedDbCache(connection);

  // 시작을 늦추지 않도록 기다리지 않는다 (같은 스토어의 이후 트랜잭션은 IndexedDB가 순서대로 처리한다)
  void cache.removeExpired();

  return { cache, plans: new IndexedDbPlanRepository(connection, cache.clear) };
};

/**
 * 웹용 HikeApi: 데스크탑과 같은 공용 게이트웨이(검증·조회·캐시 규칙)에 브라우저 어댑터(fetch·IndexedDB)를 주입하고,
 * GPX는 다운로드·파일 선택, 외부 링크는 새 탭, 로그인은 페이지 리디렉션, 구독 결제는 토스 결제창으로 대체한다.
 */
export const createWebHikeApi = async (): Promise<HikeApi> => {
  const { cache, plans } = await openStorage();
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

  // 토스 SDK는 결제를 시작할 때만 불러온다
  const billing = createTossBillingAdapter({
    clientKey: import.meta.env.VITE_TOSS_CLIENT_KEY,
    getLocation: () => window.location,
    loadSdk: loadTossSdk,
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
  };
};
