import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc/IpcChannel';
import type { IpcMainInvokeEvent } from 'electron';
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { validateAuthorizeUrl } from '@shared/cloud/AuthorizeUrlValidator';
import { OAUTH_LOOPBACK_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import { OVERPASS_ENDPOINTS } from '@shared/service/DataEndpoints';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';
import { validateHttpsUrl, validateRoutePlan } from '@shared/validation/InputValidator';
import { buildTrailTileBaseUrl } from '@shared/validation/PublicSiteUrl';
import { isAppUrl } from './AppOrigin';
import { getMainCloudOrigin } from './CloudEnv';
import { DiskCache } from './service/DiskCache';
import { GpxFileService } from './service/GpxFileService';
import { NODE_HTTP_CLIENT } from './service/HttpClient';
import { createOAuthLoopbackServer } from './service/OAuthLoopbackServer';
import { PlanStore } from './service/PlanStore';

type InvokeHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

/** 앱 자체 문서에서 온 요청만 처리한다 */
const assertTrustedSender = (event: IpcMainInvokeEvent): void => {
  const frameUrl = event.senderFrame?.url ?? '';

  if (!isAppUrl(frameUrl)) {
    throw new Error('허용되지 않은 요청입니다.');
  }
};

const resolveWindow = (event: IpcMainInvokeEvent): BrowserWindow => {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) {
    throw new Error('창을 찾을 수 없습니다.');
  }

  return window;
};

const registerHandler = (channel: IpcChannel, handler: InvokeHandler): void => {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    assertTrustedSender(event);

    return handler(event, ...args);
  });
};

/** 앱 종료 시 IPC 핸들러가 연 자원(로그인 루프백 서버)을 닫는다 */
export type DisposeIpcHandlers = () => Promise<void>;

/** 모든 IpcChannel을 서비스에 연결한다. app ready 이후 한 번 호출하고, 반환 함수는 앱 종료 시 부른다 */
export const registerIpcHandlers = (): DisposeIpcHandlers => {
  const userData = app.getPath('userData');
  // 조회·검증 로직은 웹과 같은 공용 게이트웨이, 데스크탑은 Node fetch·디스크 캐시·userData 파일만 주입한다
  const gateway = createHikeDataGateway({
    http: NODE_HTTP_CLIENT,
    cache: new DiskCache(join(userData, 'cache')),
    plans: new PlanStore(join(userData, 'plans')),
    overpassEndpoints: OVERPASS_ENDPOINTS,
    // 국내 등산로는 배포된 웹 주소의 정적 타일 (F17). 주소가 없으면 Overpass만 쓴다
    trailTileBaseUrl: buildTrailTileBaseUrl(import.meta.env.VITE_PUBLIC_SITE_URL),
  });
  const gpxFileService = new GpxFileService();
  const oauthLoopback = createOAuthLoopbackServer();

  registerHandler(IpcChannel.FETCH_TRAIL_NETWORK, async (_event, bounds) =>
    gateway.fetchTrailNetwork(bounds),
  );
  registerHandler(IpcChannel.FETCH_WEATHER, async (_event, point, elevation) =>
    gateway.fetchWeather(point, elevation),
  );
  registerHandler(IpcChannel.SEARCH_PLACE, async (_event, query) => gateway.searchPlace(query));
  registerHandler(IpcChannel.FETCH_PHOTOS, async (_event, bounds) => gateway.fetchPhotos(bounds));
  registerHandler(IpcChannel.FETCH_BUILDINGS, async (_event, path) => gateway.fetchBuildings(path));
  registerHandler(IpcChannel.LIST_PLANS, async () => gateway.listPlans());
  registerHandler(IpcChannel.SAVE_PLAN, async (_event, plan) => gateway.savePlan(plan));
  registerHandler(IpcChannel.DELETE_PLAN, async (_event, planId) => gateway.deletePlan(planId));
  registerHandler(IpcChannel.EXPORT_GPX, async (event, plan) =>
    gpxFileService.exportGpx(resolveWindow(event), validateRoutePlan(plan)),
  );
  registerHandler(IpcChannel.IMPORT_GPX, async (event) => gpxFileService.importGpx(resolveWindow(event)));
  registerHandler(IpcChannel.OPEN_EXTERNAL, async (_event, url) => {
    await shell.openExternal(validateHttpsUrl(url));
  });
  registerHandler(IpcChannel.GET_OAUTH_REDIRECT_URL, async () => OAUTH_LOOPBACK_REDIRECT_URL);
  registerHandler(IpcChannel.BEGIN_OAUTH, async (_event, authorizeUrl) => {
    // 설정된 Supabase origin의 인가 URL만 연다. 콜백 URL·code는 로그에 남기지 않는다
    const url = validateAuthorizeUrl(authorizeUrl, getMainCloudOrigin());

    return oauthLoopback.waitForCallback(async () => {
      await shell.openExternal(url);
    });
  });

  return oauthLoopback.close;
};
