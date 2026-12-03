import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { resolveRendererDevUrl } from './RendererDevUrl';

/** dev 모드에서 electron-vite가 주입하는 renderer dev 서버 URL (패키지된 앱·production에서는 null — 환경 변수가 있어도 무시) */
export const RENDERER_DEV_URL = resolveRendererDevUrl(app.isPackaged, process.env.ELECTRON_RENDERER_URL);

/** production 빌드의 renderer 진입 HTML */
export const RENDERER_INDEX_PATH = join(import.meta.dirname, '../renderer/index.html');

const DEV_ORIGIN = RENDERER_DEV_URL ? new URL(RENDERER_DEV_URL).origin : null;

/** dev 서버 origin과 HMR 웹소켓 origin (CSP connect-src용). production이면 빈 배열 */
export const getDevServerSources = (): string[] => {
  if (!DEV_ORIGIN) {
    return [];
  }

  const url = new URL(DEV_ORIGIN);
  const socketProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  return [DEV_ORIGIN, `${socketProtocol}//${url.host}`];
};

/** 앱 자체 문서(dev 서버 또는 번들된 index.html)인지 판정한다 */
export const isAppUrl = (rawUrl: string): boolean => {
  let url: URL;

  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }

  if (DEV_ORIGIN) {
    return url.origin === DEV_ORIGIN;
  }

  if (url.protocol !== 'file:') {
    return false;
  }

  try {
    return fileURLToPath(url) === RENDERER_INDEX_PATH;
  } catch {
    return false;
  }
};
