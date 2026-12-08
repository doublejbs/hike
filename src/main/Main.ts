import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, session, shell } from 'electron';
import { getDevServerSources, isAppUrl, RENDERER_DEV_URL, RENDERER_INDEX_PATH } from './AppOrigin';
import { buildContentSecurityPolicy } from '@shared/security/ContentSecurityPolicy';
import { validateHttpsUrl } from '@shared/validation/InputValidator';
import { getMainCloudOrigin } from './CloudEnv';
import { registerIpcHandlers } from './IpcRegistry';
import { resolveUserDataPath } from './UserDataPath';

const APP_NAME = 'Trail Studio';
const BACKGROUND_COLOR = '#111418';
const PRELOAD_PATH = join(import.meta.dirname, '../preload/Preload.cjs');

/**
 * 앱 자체 문서 응답에 CSP 헤더를 붙인다. 서버 설정이 올바르면 Supabase origin을 connect-src에 더한다.
 * file:// 로드에 헤더가 적용되지 않을 수 있어 production 빌드는 같은 정책을 meta 태그로도 넣는다(electron.vite.config.ts).
 */
const installContentSecurityPolicy = (): void => {
  const policy = buildContentSecurityPolicy(getDevServerSources(), getMainCloudOrigin() ?? undefined);

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';

    if (!isDocument || !isAppUrl(details.url)) {
      callback({});

      return;
    }

    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [policy] } });
  });
};

/** IPC openExternal과 같은 검증기(https만, 2048자 이하, 사용자 정보 없음)를 통과한 링크만 기본 브라우저로 연다 */
const openExternalIfHttps = (rawUrl: string): void => {
  let url: string;

  try {
    url = validateHttpsUrl(rawUrl);
  } catch {
    // 허용되지 않은 URL은 무시한다
    return;
  }

  void shell.openExternal(url);
};

const loadRenderer = async (window: BrowserWindow): Promise<void> => {
  try {
    if (RENDERER_DEV_URL) {
      await window.loadURL(RENDERER_DEV_URL);
    } else {
      await window.loadFile(RENDERER_INDEX_PATH);
    }
  } catch (error) {
    console.error('[RIDGELINE] 화면을 불러오지 못했습니다.', error);
  }
};

const createMainWindow = (): BrowserWindow => {
  const isMac = process.platform === 'darwin';
  const window = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1200,
    minHeight: 760,
    show: false,
    title: APP_NAME,
    backgroundColor: BACKGROUND_COLOR,
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 14 } } : {}),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  // 앱 밖으로의 이동은 막고, https 링크는 기본 브라우저로 연다
  window.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) {
      return;
    }

    event.preventDefault();
    openExternalIfHttps(url);
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfHttps(url);

    return { action: 'deny' };
  });

  void loadRenderer(window);

  return window;
};

const bootstrap = async (): Promise<void> => {
  app.setName(APP_NAME);
  // 이름이 바뀌어도 기존 userData 폴더(계획·캐시)를 그대로 쓴다 — 처음 읽기(whenReady 뒤) 전에 정한다 (F23)
  app.setPath('userData', resolveUserDataPath(app.getPath('appData')));
  await app.whenReady();
  nativeTheme.themeSource = 'dark';
  installContentSecurityPolicy();

  const disposeIpcHandlers = registerIpcHandlers();

  // 앱 종료 시 로그인 루프백 서버를 닫는다
  app.once('will-quit', () => {
    void disposeIpcHandlers();
  });
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
};

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

const startApp = async (): Promise<void> => {
  try {
    await bootstrap();
  } catch (error) {
    console.error('[RIDGELINE] 앱을 시작하지 못했습니다.', error);
    app.quit();
  }
};

void startApp();
