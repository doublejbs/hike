import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElevationSampler } from '@renderer/service/ElevationSampler';

const POINTS = [
  { lng: 127.5, lat: 37.5 },
  { lng: 127.501, lat: 37.501 },
];

describe('ElevationSampler — 취소', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('이미 취소된 signal이면 타일을 요청하지 않고 AbortError로 멈춘다', async () => {
    const fetchMock = vi.fn();
    const controller = new AbortController();

    vi.stubGlobal('fetch', fetchMock);
    controller.abort();

    await expect(
      new ElevationSampler().sampleElevationValues(POINTS, controller.signal),
    ).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('타일을 기다리는 중에 취소되면 응답을 기다리지 않고 바로 멈춘다', async () => {
    const controller = new AbortController();

    // 응답이 오지 않는 요청 (경로 변경·가상 등산 종료로 취소되는 상황)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );

    const request = new ElevationSampler().sampleElevationValues(POINTS, controller.signal);

    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('빈 지점 목록은 요청 없이 빈 결과', async () => {
    await expect(new ElevationSampler().sampleElevationValues([])).resolves.toEqual({
      values: [],
      missingCount: 0,
      loadedTileCount: 0,
    });
  });
});
