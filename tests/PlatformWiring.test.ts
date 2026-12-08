import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAUTH_LOOPBACK_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { IpcChannel } from '@shared/ipc/IpcChannel';
import type { HikeDataPorts } from '@shared/service/HikeDataGateway';
import { OVERPASS_ENDPOINTS, WEB_OVERPASS_ENDPOINTS } from '@shared/service/DataEndpoints';

type CapturedHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const capturedPorts = vi.hoisted((): HikeDataPorts[] => []);
const capturedHandlers = vi.hoisted(() => new Map<string, CapturedHandler>());
const exposedApis = vi.hoisted((): Record<string, unknown>[] => []);
const invokedChannels = vi.hoisted((): unknown[][] => []);
const openedUrls = vi.hoisted((): string[] => []);
const SUPABASE_ORIGIN = 'https://proj.supabase.co';

vi.mock('@shared/service/HikeDataGateway', () => ({
  createHikeDataGateway: (ports: HikeDataPorts) => {
    capturedPorts.push(ports);

    return {};
  },
}));

vi.mock('electron', () => ({
  // 존재하지 않는 경로 (시작 시 .tmp 정리가 실제 파일을 건드리지 않게)
  app: { getPath: () => '/nonexistent/ridgeline-wiring-test' },
  ipcMain: {
    handle: (channel: string, handler: CapturedHandler) => {
      capturedHandlers.set(channel, handler);
    },
  },
  ipcRenderer: {
    invoke: async (...args: unknown[]) => {
      invokedChannels.push(args);

      return undefined;
    },
  },
  contextBridge: {
    exposeInMainWorld: (_key: string, api: Record<string, unknown>) => {
      exposedApis.push(api);
    },
  },
  BrowserWindow: { fromWebContents: () => null },
  shell: {
    openExternal: async (url: string) => {
      openedUrls.push(url);
    },
  },
}));

vi.mock('../src/main/CloudEnv', () => ({ getMainCloudOrigin: () => SUPABASE_ORIGIN }));

/** IpcRegistry가 신뢰하는 발신 문서 (production의 번들 index.html) */
const TRUSTED_EVENT = { senderFrame: { url: pathToFileURL(resolve('src/renderer/index.html')).href } };

describe('플랫폼별로 주입하는 Overpass 미러', () => {
  beforeEach(() => {
    capturedPorts.length = 0;
  });

  it('미러 목록: 데스크탑 3곳, 웹은 CORS가 확인된 2곳', () => {
    expect(OVERPASS_ENDPOINTS).toEqual([
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    ]);
    expect(WEB_OVERPASS_ENDPOINTS).toEqual([
      'https://overpass-api.de/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    ]);
  });

  it('데스크탑(IpcRegistry)은 전체 미러를 주입한다', async () => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    registerIpcHandlers();

    expect(capturedPorts.map((ports) => ports.overpassEndpoints)).toEqual([OVERPASS_ENDPOINTS]);
  });

  it('웹(WebHikeApi)은 웹 미러를 주입하고, IndexedDB가 없으면 메모리 저장소로 시작한다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createWebHikeApi } = await import('@web/WebHikeApi');
    const { MemoryCache } = await import('@web/MemoryCache');
    const { MemoryPlanRepository } = await import('@web/MemoryPlanRepository');

    await createWebHikeApi();

    expect(capturedPorts.map((ports) => ports.overpassEndpoints)).toEqual([WEB_OVERPASS_ENDPOINTS]);
    expect(capturedPorts[0]?.cache).toBeInstanceOf(MemoryCache);
    expect(capturedPorts[0]?.plans).toBeInstanceOf(MemoryPlanRepository);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('데스크탑 등산로 타일 기준 주소는 VITE_PUBLIC_SITE_URL에서 만들고, 없으면 null (F17)', async () => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    try {
      vi.stubEnv('VITE_PUBLIC_SITE_URL', 'https://ridgeline.example.app/');
      registerIpcHandlers();
      vi.stubEnv('VITE_PUBLIC_SITE_URL', '');
      registerIpcHandlers();
    } finally {
      vi.unstubAllEnvs();
    }

    expect(capturedPorts.map((ports) => ports.trailTileBaseUrl)).toEqual([
      'https://ridgeline.example.app/trail-tiles/v1/',
      null,
    ]);
  });

  it('웹 등산로 타일 기준 주소는 현재 페이지 기준 ./trail-tiles/v1/ (F17)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createWebHikeApi } = await import('@web/WebHikeApi');

    try {
      vi.stubGlobal('window', { location: { href: 'https://ridgeline.example.app/?code=abc' } });
      await createWebHikeApi();
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }

    expect(capturedPorts.map((ports) => ports.trailTileBaseUrl)).toEqual([
      'https://ridgeline.example.app/trail-tiles/v1/',
    ]);
  });
});

describe('로그인(OAuth) 통로 배선', () => {
  beforeEach(() => {
    capturedHandlers.clear();
    openedUrls.length = 0;
  });

  it('데스크탑은 모든 IPC 채널(로그인 채널 포함)을 등록한다', async () => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    registerIpcHandlers();

    expect([...capturedHandlers.keys()].sort()).toEqual(Object.values(IpcChannel).sort());
  });

  it('데스크탑 redirect URL은 루프백 콜백 주소', async () => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    registerIpcHandlers();

    const handler = capturedHandlers.get(IpcChannel.GET_OAUTH_REDIRECT_URL);

    await expect(handler?.(TRUSTED_EVENT)).resolves.toBe(OAUTH_LOOPBACK_REDIRECT_URL);
  });

  it.each([
    ['문자열 아님', 123],
    ['다른 origin', 'https://evil.example/auth/v1/authorize?provider=google'],
    ['https 아님', 'http://proj.supabase.co/auth/v1/authorize'],
    ['너무 긴 URL', `${SUPABASE_ORIGIN}/auth/v1/authorize?x=${'a'.repeat(5000)}`],
  ])('데스크탑 beginOAuth는 %s 인자를 거부하고 브라우저를 열지 않는다', async (_name, value) => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    registerIpcHandlers();

    const handler = capturedHandlers.get(IpcChannel.BEGIN_OAUTH);

    await expect(handler?.(TRUSTED_EVENT, value)).rejects.toThrow(/[가-힣]/);
    expect(openedUrls).toEqual([]);
  });

  it('신뢰하지 않는 문서의 로그인 요청은 거부한다', async () => {
    const { registerIpcHandlers } = await import('../src/main/IpcRegistry');

    registerIpcHandlers();

    const handler = capturedHandlers.get(IpcChannel.GET_OAUTH_REDIRECT_URL);

    await expect(handler?.({ senderFrame: { url: 'https://evil.example/' } })).rejects.toThrow(
      /허용되지 않은/,
    );
  });

  it('preload는 로그인 메서드를 각 채널로 전달한다', async () => {
    await import('../src/preload/Preload');

    const api = exposedApis[0] as unknown as HikeApi;
    const url = `${SUPABASE_ORIGIN}/auth/v1/authorize?provider=google`;

    await api.getOAuthRedirectUrl();
    await api.beginOAuth(url);

    expect(invokedChannels).toEqual([[IpcChannel.GET_OAUTH_REDIRECT_URL], [IpcChannel.BEGIN_OAUTH, url]]);
  });

  it('preload의 개인정보처리방침 주소는 VITE_PUBLIC_SITE_URL에서 만들고, 없거나 잘못되면 null', async () => {
    await import('../src/preload/Preload');

    const api = exposedApis[0] as unknown as HikeApi;

    try {
      vi.stubEnv('VITE_PUBLIC_SITE_URL', 'https://ridgeline.example.app/');
      expect(api.getPrivacyPolicyUrl()).toBe('https://ridgeline.example.app/Privacy.html');

      vi.stubEnv('VITE_PUBLIC_SITE_URL', 'http://ridgeline.example.app');
      expect(api.getPrivacyPolicyUrl()).toBeNull();

      vi.stubEnv('VITE_PUBLIC_SITE_URL', '');
      expect(api.getPrivacyPolicyUrl()).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('preload의 hasTrailTiles는 등산로 타일 기준 주소를 만들 수 있을 때만 true (F24)', async () => {
    await import('../src/preload/Preload');

    const api = exposedApis[0] as unknown as HikeApi;

    try {
      vi.stubEnv('VITE_PUBLIC_SITE_URL', 'https://ridgeline.example.app/');
      expect(api.hasTrailTiles()).toBe(true);

      vi.stubEnv('VITE_PUBLIC_SITE_URL', '');
      expect(api.hasTrailTiles()).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('웹의 개인정보처리방침 주소는 현재 페이지 기준 ./Privacy.html', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createWebHikeApi } = await import('@web/WebHikeApi');
    const api = await createWebHikeApi();

    try {
      vi.stubGlobal('window', { location: { href: 'https://ridgeline.example.app/?code=abc' } });
      expect(api.getPrivacyPolicyUrl()).toBe('https://ridgeline.example.app/Privacy.html');
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
  });

  it('웹 HikeApi는 로그인 메서드를 제공한다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createWebHikeApi } = await import('@web/WebHikeApi');
    const api = await createWebHikeApi();

    expect(typeof api.getOAuthRedirectUrl).toBe('function');
    expect(typeof api.beginOAuth).toBe('function');
    warn.mockRestore();
  });
});
