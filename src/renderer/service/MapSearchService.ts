import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { isSupersededRequestError } from '@shared/service/SupersededRequestError';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { moveCameraToPlace } from '@renderer/map/CameraMoves';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useMapSearchStore } from '@renderer/state/MapSearchStore';
import { showToast } from '@renderer/state/ToastStore';
import { toErrorMessage } from '@renderer/util/ErrorMessage';

/** 지도 위 지명 검색 결과 최대 개수 */
export const MAP_SEARCH_RESULT_LIMIT = 8;
const SEARCH_FAILURE_MESSAGE = '지명 검색에 실패했습니다.';

/** 지도 위 지명 검색 최신 요청 번호 (늦게 도착한 이전 결과는 버린다) */
let mapSearchToken = 0;

/** Enter로만 호출한다 (Nominatim 이용 정책: 자동완성 금지). 간격 제한은 window.hike.searchPlace가 산 탐색 검색과 공유한다 */
export const searchMapPlaces = async (query: string): Promise<void> => {
  const trimmed = query.trim();

  mapSearchToken += 1;

  const token = mapSearchToken;

  if (!trimmed) {
    return;
  }

  useMapSearchStore.getState().startSearch();

  try {
    const results = await window.hike.searchPlace(trimmed);

    if (token !== mapSearchToken) {
      return;
    }

    useMapSearchStore.getState().setResults(results.slice(0, MAP_SEARCH_RESULT_LIMIT));

    // 가상 등산 중에는 검색창이 숨겨져 있으므로, 끝난 뒤 지난 목록이 다시 열려 있지 않게 닫아 둔다
    if (useFlythroughStore.getState().isActive) {
      useMapSearchStore.getState().closeList();
    }
  } catch (error) {
    if (token !== mapSearchToken) {
      return;
    }

    // 다른 화면의 검색에 밀려 취소된 요청: 사용자가 일으킨 오류가 아니므로 조용히 닫는다
    if (isSupersededRequestError(error)) {
      useMapSearchStore.getState().cancelSearch();

      return;
    }

    useMapSearchStore.getState().setFailed();
    showToast(toErrorMessage(error, SEARCH_FAILURE_MESSAGE), ToastLevel.DANGER);
  }
};

/**
 * 입력 변경: 진행 중인 검색 결과는 버린다(이전 검색어의 결과가 늦게 와서 목록을 열지 않게).
 * 입력을 모두 지우면 결과·임시 표시도 함께 지운다.
 */
export const changeMapSearchQuery = (query: string): void => {
  mapSearchToken += 1;

  const store = useMapSearchStore.getState();

  if (query.trim() === '') {
    store.reset();
  } else if (store.searchState === LoadState.LOADING) {
    store.cancelSearch();
  }

  useMapSearchStore.getState().setQuery(query);
};

/** 결과 선택: 지도만 옮기고 임시 표시를 둔다 (산 선택·등산로·계획은 그대로) */
export const selectMapPlace = (place: GeocodeResult): void => {
  useMapSearchStore.getState().selectPlace(place);
  moveCameraToPlace(place);
};

/** 입력·결과·임시 표시를 모두 지우고 진행 중인 검색 결과를 버린다 */
export const clearMapSearch = (): void => {
  mapSearchToken += 1;
  useMapSearchStore.getState().reset();
};
