import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import { fitToPath } from '@renderer/map/CameraMoves';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { openEastWestTrailSection } from '@renderer/service/PlanService';
import { analyzeRoute } from '@renderer/service/RouteService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));

const SECTION: EastWestTrailSection = {
  number: 4,
  via: ['태안읍행정복지센터', '흥주사', '오석산', '팔봉산주차장'],
  officialKm: 14.7,
  regions: ['태안군', '서산시'],
  lengthKm: 15.1,
  path: [
    [126.3, 36.7],
    [126.35, 36.75],
    [126.45, 36.8],
  ],
};

/** 구간 path (고도 0 — DEM에서 샘플링) */
const SECTION_PATH = [
  { lng: 126.3, lat: 36.7, elevation: 0 },
  { lng: 126.35, lat: 36.75, elevation: 0 },
  { lng: 126.45, lat: 36.8, elevation: 0 },
];

describe('PlanService — 동서트레일 구간 열기 (F19)', () => {
  beforeEach(() => {
    useRouteStore.getState().resetRoute();
    useExploreStore.getState().setMountain(null);
    vi.mocked(showToast).mockClear();
    vi.mocked(fitToPath).mockClear();
    vi.mocked(analyzeRoute).mockClear();
  });

  afterEach(() => {
    useRouteStore.getState().resetRoute();
    useExploreStore.getState().setMountain(null);
  });

  it('구간을 경로로 열고 성공 토스트를 띄운다', async () => {
    await openEastWestTrailSection(SECTION);

    const route = useRouteStore.getState();

    expect(route.name).toBe('동서트레일 4구간 (태안읍행정복지센터 → 팔봉산주차장)');
    expect(route.planId).toBeNull();
    expect(route.waypoints).toHaveLength(2);
    expect(fitToPath).toHaveBeenCalledTimes(1);
    expect(analyzeRoute).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('동서트레일 4구간을 경로로 불러왔습니다.', ToastLevel.SUCCESS);
  });

  it('이미 열린 구간을 다시 고르면 경로를 다시 만들지 않고 지도만 맞춘다 (이름·메모·출발·저장 연결 유지)', async () => {
    await openEastWestTrailSection(SECTION);
    useExploreStore.getState().setMountain({
      id: 'ewt-4',
      name: '동서트레일 4구간',
      region: '태안군, 서산시',
      elevation: 0,
      summit: { lng: 126.35, lat: 36.75 },
    });
    useRouteStore.getState().setPlanMeta({
      planId: 'plan-1',
      name: '내 동서트레일',
      memo: '메모',
      departure: '2026-12-08T07:00',
    });
    vi.mocked(showToast).mockClear();
    vi.mocked(fitToPath).mockClear();
    vi.mocked(analyzeRoute).mockClear();

    const waypointsBefore = useRouteStore.getState().waypoints;

    await openEastWestTrailSection(SECTION);

    const route = useRouteStore.getState();

    expect(route).toMatchObject({
      planId: 'plan-1',
      name: '내 동서트레일',
      memo: '메모',
      departure: '2026-12-08T07:00',
    });
    expect(route.waypoints).toBe(waypointsBefore);
    expect(analyzeRoute).not.toHaveBeenCalled();
    expect(fitToPath).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fitToPath).mock.calls[0]?.[0]).toEqual(SECTION_PATH);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('열린 구간의 경로를 지운 뒤 같은 구간을 다시 고르면 경로를 다시 만든다', async () => {
    await openEastWestTrailSection(SECTION);
    useExploreStore.getState().setMountain({
      id: 'ewt-4',
      name: '동서트레일 4구간',
      region: '태안군, 서산시',
      elevation: 0,
      summit: { lng: 126.35, lat: 36.75 },
    });
    useRouteStore.getState().resetRoute();
    vi.mocked(showToast).mockClear();
    vi.mocked(fitToPath).mockClear();
    vi.mocked(analyzeRoute).mockClear();

    await openEastWestTrailSection(SECTION);

    expect(useRouteStore.getState().waypoints).toHaveLength(2);
    expect(useRouteStore.getState().name).toBe('동서트레일 4구간 (태안읍행정복지센터 → 팔봉산주차장)');
    expect(analyzeRoute).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('동서트레일 4구간을 경로로 불러왔습니다.', ToastLevel.SUCCESS);
  });

  it('다른 구간이 열려 있으면 새 구간으로 경로를 다시 만든다', async () => {
    useExploreStore.getState().setMountain({
      id: 'ewt-5',
      name: '동서트레일 5구간',
      region: '서산시',
      elevation: 0,
      summit: { lng: 126.5, lat: 36.8 },
    });

    await openEastWestTrailSection(SECTION);

    expect(useRouteStore.getState().name).toBe('동서트레일 4구간 (태안읍행정복지센터 → 팔봉산주차장)');
    expect(analyzeRoute).toHaveBeenCalled();
  });
});
