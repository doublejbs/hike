import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { BoundingBox } from '@shared/model/BoundingBox';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { getMap } from '@renderer/map/MapRegistry';
import { ObjectType } from '@renderer/model/ObjectType';
import { TRAIL_NOT_ROUTABLE_MESSAGE, createRouteFromTrail } from '@renderer/service/RouteService';
import { VIEWPORT_TRAIL_DEBOUNCE_MS, viewportTrailService } from '@renderer/service/ViewportTrailService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { flushPromises } from './CloudFakes';

const mountains = vi.hoisted(() => ({
  busan: { id: 'mt-busan', name: '부산산', region: '부산', elevation: 600, summit: { lng: 129.05, lat: 35.152 } },
}));

vi.mock('@renderer/data/Mountains', () => ({ MOUNTAINS: [mountains.busan] }));
vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: {
    sampleElevations: vi.fn(async (points: unknown[]) => ({ elevations: points.map(() => 100), missingCount: 0 })),
  },
}));
vi.mock('@renderer/map/MapRegistry', () => ({ getMap: vi.fn(() => null) }));
vi.mock('@renderer/map/CameraMoves', () => ({ flyToSummit: vi.fn() }));
vi.mock('@renderer/cloud/SubscriptionService', () => ({ isFeatureAvailable: vi.fn(() => false) }));

/** 칸 1290_351 (부산) */
const BUSAN_VIEW = { bounds: { south: 35.11, west: 129.01, north: 35.19, east: 129.09 }, zoom: 12 };
/** 칸 1270_376·1271_376 (서울 북쪽) — 부산 등산로가 화면 밖이 된다 */
const SEOUL_VIEW = { bounds: { south: 37.61, west: 127.01, north: 37.69, east: 127.19 }, zoom: 12 };

const BUSAN_TRAIL: Trail = {
  id: 'way/b',
  kind: TrailKind.PATH,
  points: [
    { lng: 129.05, lat: 35.15 },
    { lng: 129.051, lat: 35.151 },
  ],
  nodeIds: ['b1', 'b2'],
};

/** 응답을 직접 돌려주는 등산로 조회 (산 영역 조회는 끝나지 않은 채로 둔다) */
const requests: { bounds: BoundingBox; resolve: (network: TrailNetwork) => void }[] = [];

describe('화면 밖 등산로로 경로 만들기 — 실제 산 선택·화면 영역 서비스 (F26)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      hike: {
        hasTrailTiles: () => true,
        fetchTrailNetwork: vi.fn(
          async (bounds: BoundingBox) =>
            new Promise<TrailNetwork>((resolve) => {
              requests.push({ bounds, resolve });
            }),
        ),
        fetchPhotos: vi.fn(async () => []),
        fetchWeather: vi.fn(async () => null),
      },
    });
    vi.mocked(getMap).mockReturnValue({ getCenter: () => ({ lng: 127.1, lat: 37.65 }) } as unknown as MaplibreMap);
  });

  afterEach(() => {
    viewportTrailService.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('산을 자동으로 고르며 화면 영역 칸을 정리해도 기준 등산로 칸은 남아 경로를 만든다', async () => {
    viewportTrailService.updateViewport(BUSAN_VIEW);
    await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_DEBOUNCE_MS);
    await flushPromises();
    requests[0]!.resolve({ bounds: requests[0]!.bounds, trails: [BUSAN_TRAIL], pois: [], fetchedAt: '2026-12-08T00:00:00Z' });
    await flushPromises();

    expect(useExploreStore.getState().network?.trails.map((trail) => trail.id)).toEqual([BUSAN_TRAIL.id]);

    // 서울로 화면을 옮긴다 — 부산 칸은 화면 밖, 작성 중인 경로도 없다
    viewportTrailService.updateViewport(SEOUL_VIEW);
    useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: BUSAN_TRAIL.id });

    createRouteFromTrail(BUSAN_TRAIL.id);

    expect(useExploreStore.getState().mountain?.id).toBe('mt-busan');
    expect(viewportTrailService.listLoadedCellKeys()).toEqual(['1290_351']);
    expect(showToast).not.toHaveBeenCalledWith(TRAIL_NOT_ROUTABLE_MESSAGE, expect.anything());
    expect(useRouteStore.getState().isEditing).toBe(true);
    expect(useRouteStore.getState().waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['b1', 'b2']);
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.TRAIL, id: BUSAN_TRAIL.id });
  });
});
