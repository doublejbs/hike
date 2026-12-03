import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { elevationSampler } from '@renderer/service/ElevationSampler';
import { analyzeRoute } from '@renderer/service/RouteService';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: { sampleElevations: vi.fn() },
}));

const POINT_A: GeoPoint = { lng: 127, lat: 37.5 };
const POINT_B: GeoPoint = { lng: 127.001, lat: 37.5005 };

describe('RouteService — 계정 전환 시 분석 무효화', () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    useRouteStore.getState().resetRoute();
  });

  it('분석 중 사용자 데이터가 초기화되면 늦게 끝난 결과와 알림을 버린다', async () => {
    let finishSampling: (value: { elevations: number[]; missingCount: number }) => void = () => undefined;

    vi.mocked(elevationSampler.sampleElevations).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSampling = resolve;
        }),
    );
    useRouteStore.setState({
      waypoints: [
        { point: POINT_A, nodeId: null },
        { point: POINT_B, nodeId: null },
      ],
      legs: [[POINT_A, POINT_B]],
      sourcePath: null,
    });

    const pending = analyzeRoute();

    resetUserData();
    finishSampling({ elevations: [100, 120, 140], missingCount: 2 });
    await pending;

    expect(showToast).not.toHaveBeenCalled();
    expect(useRouteStore.getState().profile).toEqual([]);
    expect(useRouteStore.getState().analysisState).toBe(LoadState.IDLE);
  });
});
