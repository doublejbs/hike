import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { SupersededRequestError } from '@shared/service/SupersededRequestError';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { moveCameraToPlace } from '@renderer/map/CameraMoves';
import {
  changeMapSearchQuery,
  clearMapSearch,
  searchMapPlaces,
  selectMapPlace,
} from '@renderer/service/MapSearchService';
import { searchPlaces } from '@renderer/service/MountainService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useMapSearchStore } from '@renderer/state/MapSearchStore';
import { showToast } from '@renderer/state/ToastStore';
import { flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ moveCameraToPlace: vi.fn(), flyToSummit: vi.fn() }));
vi.mock('@renderer/cloud/RecentService', () => ({ recordRecentMountain: vi.fn(async () => undefined) }));

const createResult = (index: number): GeocodeResult => ({
  id: `node/${index}`,
  name: `장소${index}`,
  label: `장소${index}, 서울, 대한민국`,
  category: 'station',
  point: { lng: 127 + index / 100, lat: 37.5 },
});

/** 바깥에서 resolve·reject 할 수 있는 약속 */
const createDeferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

describe('지도 위 지명 검색 흐름', () => {
  const searchPlace = vi.fn<(query: string) => Promise<GeocodeResult[]>>();

  beforeEach(() => {
    clearMapSearch();
    useFlythroughStore.getState().exit();
    searchPlace.mockReset();
    vi.mocked(showToast).mockClear();
    vi.mocked(moveCameraToPlace).mockClear();
    vi.stubGlobal('window', { hike: { searchPlace } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('검색하면 불러오는 중 → 결과(최대 8개)와 열린 목록', async () => {
    const deferred = createDeferred<GeocodeResult[]>();

    searchPlace.mockReturnValueOnce(deferred.promise);

    const pending = searchMapPlaces('  서울역 ');

    expect(searchPlace).toHaveBeenCalledWith('서울역');
    expect(useMapSearchStore.getState().searchState).toBe(LoadState.LOADING);
    expect(useMapSearchStore.getState().isListOpen).toBe(true);

    deferred.resolve(Array.from({ length: 10 }, (_, index) => createResult(index)));
    await pending;

    const state = useMapSearchStore.getState();

    expect(state.searchState).toBe(LoadState.READY);
    expect(state.results).toHaveLength(8);
    expect(state.activeIndex).toBe(-1);
    expect(state.isListOpen).toBe(true);
  });

  it('빈 검색어는 요청하지 않는다', async () => {
    await searchMapPlaces('   ');

    expect(searchPlace).not.toHaveBeenCalled();
    expect(useMapSearchStore.getState().searchState).toBe(LoadState.IDLE);
  });

  it('늦게 도착한 이전 검색 결과는 버린다', async () => {
    const first = createDeferred<GeocodeResult[]>();
    const second = createDeferred<GeocodeResult[]>();

    searchPlace.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const firstPending = searchMapPlaces('하나');
    const secondPending = searchMapPlaces('둘');

    second.resolve([createResult(2)]);
    await secondPending;
    first.resolve([createResult(1)]);
    await firstPending;

    expect(useMapSearchStore.getState().results.map((result) => result.id)).toEqual(['node/2']);
  });

  it('밀린 요청(SupersededRequestError)은 토스트 없이 무시한다', async () => {
    const first = createDeferred<GeocodeResult[]>();

    searchPlace.mockReturnValueOnce(first.promise).mockResolvedValueOnce([createResult(3)]);

    const firstPending = searchMapPlaces('하나');

    await searchMapPlaces('둘');
    first.reject(new SupersededRequestError());
    await firstPending;

    expect(showToast).not.toHaveBeenCalled();
    expect(useMapSearchStore.getState().searchState).toBe(LoadState.READY);
    expect(useMapSearchStore.getState().results).toHaveLength(1);
  });

  it('다른 검색(산 탐색 패널)에 밀려 취소되면 조용히 목록을 닫는다 (IPC를 건넌 메시지 오류 포함)', async () => {
    searchPlace.mockRejectedValueOnce(new Error(new SupersededRequestError().message));

    await searchMapPlaces('하나');

    expect(showToast).not.toHaveBeenCalled();
    expect(useMapSearchStore.getState().searchState).toBe(LoadState.IDLE);
    expect(useMapSearchStore.getState().isListOpen).toBe(false);
  });

  it('실패하면 오류 상태와 토스트', async () => {
    searchPlace.mockRejectedValueOnce(new Error('지명 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.'));

    await searchMapPlaces('하나');

    expect(useMapSearchStore.getState().searchState).toBe(LoadState.ERROR);
    expect(useMapSearchStore.getState().results).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(
      '지명 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      ToastLevel.DANGER,
    );
  });

  it('결과를 고르면 지도만 옮기고 선택 위치를 기억한다 (산 선택은 그대로)', async () => {
    const result = createResult(4);

    searchPlace.mockResolvedValueOnce([result]);
    useExploreStore.getState().setMountain(null);
    await searchMapPlaces('장소');
    selectMapPlace(result);

    const state = useMapSearchStore.getState();

    expect(moveCameraToPlace).toHaveBeenCalledWith(result);
    expect(state.selectedPlace).toEqual(result);
    expect(state.isListOpen).toBe(false);
    expect(state.query).toBe(result.name);
    expect(useExploreStore.getState().mountain).toBeNull();
  });

  it('지우면 입력·결과·선택 위치를 모두 비우고, 진행 중이던 검색 결과는 버린다', async () => {
    const deferred = createDeferred<GeocodeResult[]>();

    searchPlace.mockReturnValueOnce(deferred.promise);
    selectMapPlace(createResult(5));

    const pending = searchMapPlaces('장소');

    clearMapSearch();
    deferred.resolve([createResult(6)]);
    await pending;
    await flushPromises();

    const state = useMapSearchStore.getState();

    expect(state.query).toBe('');
    expect(state.results).toEqual([]);
    expect(state.selectedPlace).toBeNull();
    expect(state.searchState).toBe(LoadState.IDLE);
  });

  it('검색 중 입력을 바꾸면 이전 검색어의 결과가 늦게 와도 목록을 열지 않는다', async () => {
    const deferred = createDeferred<GeocodeResult[]>();

    searchPlace.mockReturnValueOnce(deferred.promise);

    const pending = searchMapPlaces('하나');

    changeMapSearchQuery('하나둘');
    deferred.resolve([createResult(7)]);
    await pending;

    const state = useMapSearchStore.getState();

    expect(state.query).toBe('하나둘');
    expect(state.searchState).toBe(LoadState.IDLE);
    expect(state.results).toEqual([]);
    expect(state.isListOpen).toBe(false);
  });

  it('입력을 모두 지우면 결과·임시 표시도 지운다', () => {
    selectMapPlace(createResult(8));
    changeMapSearchQuery('  ');

    const state = useMapSearchStore.getState();

    expect(state.query).toBe('  ');
    expect(state.selectedPlace).toBeNull();
    expect(state.results).toEqual([]);
  });

  it('가상 등산 중에 도착한 결과는 목록을 열지 않는다', async () => {
    searchPlace.mockResolvedValueOnce([createResult(9)]);
    useFlythroughStore.getState().enter();

    await searchMapPlaces('장소');

    expect(useMapSearchStore.getState().results).toHaveLength(1);
    expect(useMapSearchStore.getState().isListOpen).toBe(false);
  });
});

describe('산 탐색 패널 지명 검색 (같은 간격 제한 공유)', () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    useExploreStore.getState().setSearch([], LoadState.IDLE);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('지도 검색에 밀려 취소되면(IPC를 건넌 메시지 오류) 토스트 없이 IDLE로 둔다', async () => {
    vi.stubGlobal('window', {
      hike: {
        searchPlace: vi.fn(async () => Promise.reject(new Error(new SupersededRequestError().message))),
      },
    });

    await searchPlaces('설악산');

    expect(showToast).not.toHaveBeenCalled();
    expect(useExploreStore.getState().searchState).toBe(LoadState.IDLE);
    expect(useExploreStore.getState().searchResults).toEqual([]);
  });

  it('다른 실패는 기존대로 오류 상태와 토스트', async () => {
    vi.stubGlobal('window', {
      hike: { searchPlace: vi.fn(async () => Promise.reject(new Error('지명 검색에 실패했습니다.'))) },
    });

    await searchPlaces('설악산');

    expect(showToast).toHaveBeenCalledWith('지명 검색에 실패했습니다.', ToastLevel.DANGER);
    expect(useExploreStore.getState().searchState).toBe(LoadState.ERROR);
  });
});
