import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { IpcChannel } from '@shared/ipc/IpcChannel';
import type { HikeApi } from '@shared/ipc/HikeApi';
import {
  buildPrivacyPolicyUrl,
  buildSubscribePageUrl,
  buildTermsUrl,
  buildTrailTileBaseUrl,
  resolvePublicSiteBase,
} from '@shared/validation/PublicSiteUrl';
import { contextBridge, ipcRenderer } from 'electron';

/** ipcRenderer.invoke가 붙이는 "Error invoking remote method '...': Error: " 접두사 */
const REMOTE_ERROR_PREFIX = /^Error invoking remote method '[^']*': (?:\w*Error: )?/;

/** main에서 던진 한글 메시지만 남긴 Error로 다시 던진다 */
const invoke = async <T>(channel: IpcChannel, ...args: unknown[]): Promise<T> => {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(message.replace(REMOTE_ERROR_PREFIX, ''), { cause: error });
  }
};

const api: HikeApi = {
  fetchTrailNetwork: async (bounds) => invoke(IpcChannel.FETCH_TRAIL_NETWORK, bounds),
  // main(IpcRegistry)과 같은 규칙으로 빌드 시 값에서 판단한다 — IPC가 필요 없다
  hasTrailTiles: () => buildTrailTileBaseUrl(import.meta.env.VITE_PUBLIC_SITE_URL) !== null,
  fetchWeather: async (point, elevation) => invoke(IpcChannel.FETCH_WEATHER, point, elevation),
  searchPlace: async (query) => invoke(IpcChannel.SEARCH_PLACE, query),
  fetchPhotos: async (bounds) => invoke(IpcChannel.FETCH_PHOTOS, bounds),
  fetchBuildings: async (path) => invoke(IpcChannel.FETCH_BUILDINGS, path),
  listPlans: async () => invoke(IpcChannel.LIST_PLANS),
  savePlan: async (plan) => invoke(IpcChannel.SAVE_PLAN, plan),
  deletePlan: async (planId) => invoke(IpcChannel.DELETE_PLAN, planId),
  exportGpx: async (plan) => invoke(IpcChannel.EXPORT_GPX, plan),
  importGpx: async () => invoke(IpcChannel.IMPORT_GPX),
  openExternal: async (url) => invoke(IpcChannel.OPEN_EXTERNAL, url),
  // 빌드 시 정적 치환되는 값이라 IPC가 필요 없다
  getPrivacyPolicyUrl: () => buildPrivacyPolicyUrl(import.meta.env.VITE_PUBLIC_SITE_URL),
  getTermsUrl: () => buildTermsUrl(import.meta.env.VITE_PUBLIC_SITE_URL),
  // 공유 링크는 배포된 웹 주소로 만든다 (F31 — 데스크탑은 링크를 열지 않는다)
  getPlanShareBaseUrl: () => resolvePublicSiteBase(import.meta.env.VITE_PUBLIC_SITE_URL),
  canOpenPlanShareLinks: () => false,
  // 결제창은 웹 origin이 필요해 앱 안에서 열지 않는다 — 웹 구독 화면을 시스템 브라우저로 연다
  getBillingCheckout: () => {
    const subscribePageUrl = buildSubscribePageUrl(import.meta.env.VITE_PUBLIC_SITE_URL);

    return {
      mode: BillingCheckoutMode.EXTERNAL_SITE,
      isReady: subscribePageUrl !== null,
      subscribePageUrl,
    };
  },
  requestBillingAuth: async () => {
    throw new BillingRequestError(BillingErrorCode.NOT_CONFIGURED);
  },
  getOAuthRedirectUrl: async () => invoke(IpcChannel.GET_OAUTH_REDIRECT_URL),
  beginOAuth: async (authorizeUrl) => invoke(IpcChannel.BEGIN_OAUTH, authorizeUrl),
};

contextBridge.exposeInMainWorld('hike', api);
