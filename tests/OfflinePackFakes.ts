import type { RoutePlan } from '@shared/model/RoutePlan';
import type { OfflinePackStoragePort } from '@mobile/port/OfflinePackStoragePort';
import { isSafeOfflinePackPath } from '@mobile/util/OfflinePackPaths';

/** 오프라인 팩 테스트용 계획 (북한산 근처 짧은 경로) */
export const createPackPlan = (overrides: Partial<RoutePlan> = {}): RoutePlan => ({
  id: 'plan-1',
  name: '북한산 백운대',
  mountain: {
    id: 'bukhansan',
    name: '북한산',
    elevation: 836,
    region: '서울',
    summit: { lat: 37.6586, lng: 126.978 },
  },
  waypoints: [],
  path: [
    { lat: 37.65, lng: 126.98, elevation: 120 },
    { lat: 37.655, lng: 126.979, elevation: 480 },
    { lat: 37.6586, lng: 126.978, elevation: 836 },
  ],
  departure: '2026-12-10T07:00:00.000Z',
  memo: '',
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
  ...overrides,
});

/** 메모리 저장소 (경로 규칙은 실제 어댑터와 같게 검사한다) */
export const createMemoryPackStorage = () => {
  const files = new Map<string, Uint8Array | string>();
  const writes: string[] = [];

  const assertSafe = (path: string) => {
    if (!isSafeOfflinePackPath(path)) {
      throw new Error(`unsafe path: ${path}`);
    }
  };

  const port: OfflinePackStoragePort = {
    writeBytes: async (path, bytes) => {
      assertSafe(path);
      writes.push(path);
      files.set(path, bytes);
    },
    readBytes: async (path) => {
      assertSafe(path);

      const value = files.get(path);

      return value instanceof Uint8Array ? value : null;
    },
    writeText: async (path, text) => {
      assertSafe(path);
      writes.push(path);
      files.set(path, text);
    },
    readText: async (path) => {
      assertSafe(path);

      const value = files.get(path);

      return typeof value === 'string' ? value : null;
    },
    getSize: async (path) => {
      assertSafe(path);

      const value = files.get(path);

      if (value === undefined) {
        return null;
      }

      return typeof value === 'string' ? value.length : value.length;
    },
    list: async (path) => {
      assertSafe(path);

      const prefix = `${path}/`;
      const names = new Set<string>();

      files.forEach((_, key) => {
        if (key.startsWith(prefix)) {
          names.add(key.slice(prefix.length).split('/')[0] ?? '');
        }
      });

      return [...names];
    },
    removeDirectory: async (path) => {
      assertSafe(path);
      [...files.keys()].forEach((key) => {
        if (key === path || key.startsWith(`${path}/`)) {
          files.delete(key);
        }
      });
    },
  };

  return { port, files, writes };
};

export const BASE_TEMPLATE = 'https://tiles.openfreemap.org/planet/20261201_001001_pt/{z}/{x}/{y}.pbf';

/** TileJSON 응답 */
export const createTileJsonResponse = (template: string = BASE_TEMPLATE): Response =>
  new Response(JSON.stringify({ tiles: [template], minzoom: 0, maxzoom: 14 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

/** 바이트 응답 (주소 길이만큼의 바이트 — 내용으로 주소를 알 수 있게) */
export const createBytesResponse = (url: string): Response =>
  new Response(new TextEncoder().encode(url), { status: 200 });
