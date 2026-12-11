import { PaidFeature } from '@shared/billing/PaidFeature';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { isSupersededRequestError } from '@shared/service/SupersededRequestError';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { recordRecentMountain } from '@renderer/cloud/RecentService';
import { isFeatureAvailable } from '@renderer/cloud/SubscriptionService';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { flyToSummit } from '@renderer/map/CameraMoves';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { boundsAround } from '@renderer/util/GeoExtra';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import { elevationSampler } from './ElevationSampler';
import { beginRouteLoad } from './RouteLoadGeneration';
import { viewportTrailService } from './ViewportTrailService';

/** 정상 기준 등산로 조회 범위 (±위도, ±경도) */
const NETWORK_LAT_SPAN = 0.04;
const NETWORK_LNG_SPAN = 0.05;

interface SelectOptions {
  /** 현재 경로를 유지한다 (계획 불러오기·GPX 가져오기) */
  keepRoute?: boolean;
  /** 정상으로 카메라 이동 여부 */
  fly?: boolean;
  /** 화면 밖이라도 남길 화면 영역 칸의 좌표 (경로 작성 산 자동 선택의 기준 등산로·POI — F26) */
  protectPoints?: GeoPoint[];
  /** 최근 본 산에 기록할지 (기본 true — 공유받은 계획을 열 때는 남의 산을 내 기록에 남기지 않는다, F31) */
  shouldRecordRecent?: boolean;
}

/** 사진 조회 실패 시 안내 (다른 기능에는 영향 없음) */
const PHOTO_FAILURE_MESSAGE = '현장 사진을 불러오지 못했습니다. 등산로·기상 정보는 그대로 이용할 수 있습니다.';

let selectionToken = 0;
/** 지명 검색 최신 요청 번호 (늦게 도착한 이전 결과는 버린다) */
let searchToken = 0;

// 로그아웃·계정 전환 뒤에 도착한 이전 산의 조회 결과를 버린다
onUserDataReset(() => {
  selectionToken += 1;
  searchToken += 1;
});

/**
 * 산 영역 등산로: 네트워크를 그 산 영역으로 새로 시작하고(현재 화면 안의 화면 영역 칸은 남긴다 — F24),
 * 도착하면 화면 영역 칸과 합쳐 그래프를 다시 만든다
 */
const loadTrailNetwork = async (mountain: Mountain, token: number, protectPoints: GeoPoint[]): Promise<void> => {
  const bounds = boundsAround(mountain.summit, NETWORK_LAT_SPAN, NETWORK_LNG_SPAN);

  viewportTrailService.beginMountainSeed(bounds, protectPoints);

  try {
    const network = await window.hike.fetchTrailNetwork(bounds);

    if (token !== selectionToken) {
      return;
    }

    viewportTrailService.applyMountainSeed(network);

    if (network.trails.length === 0) {
      showToast('이 지역에서 등산로 데이터를 찾지 못했습니다.', ToastLevel.WARNING);
    }
  } catch (error) {
    if (token !== selectionToken) {
      return;
    }

    useExploreStore.getState().setNetworkState(LoadState.ERROR);
    showToast(toErrorMessage(error, '등산로 데이터를 불러오지 못했습니다.'), ToastLevel.DANGER);
  }
};

/** 등산로와 같은 영역의 현장 사진. 실패해도 낮은 수준의 안내만 띄운다 */
const loadPhotos = async (mountain: Mountain, token: number): Promise<void> => {
  usePhotoStore.getState().setPhotos([], LoadState.LOADING);

  try {
    const photos = await window.hike.fetchPhotos(boundsAround(mountain.summit, NETWORK_LAT_SPAN, NETWORK_LNG_SPAN));

    if (token === selectionToken) {
      usePhotoStore.getState().setPhotos(photos, LoadState.READY);
    }
  } catch {
    if (token === selectionToken) {
      usePhotoStore.getState().setPhotos([], LoadState.ERROR);
      showToast(PHOTO_FAILURE_MESSAGE, ToastLevel.INFO);
    }
  }
};

/**
 * 기상 예보는 Plus 전용 기능(기상 탭·가상 등산 날씨 효과)만 쓴다. 잠겨 있으면 요청하지 않고 IDLE로 둔다 —
 * 구독 상태가 나중에 풀리면 loadWeatherIfAllowed가 불러온다.
 */
const loadWeather = async (mountain: Mountain, token: number): Promise<void> => {
  if (!isFeatureAvailable(PaidFeature.WEATHER)) {
    useExploreStore.getState().setWeather(null, LoadState.IDLE);

    return;
  }

  useExploreStore.getState().setWeather(null, LoadState.LOADING);

  try {
    const weather = await window.hike.fetchWeather(mountain.summit, mountain.elevation > 0 ? mountain.elevation : undefined);

    if (token === selectionToken) {
      useExploreStore.getState().setWeather(weather, LoadState.READY);
    }
  } catch (error) {
    if (token === selectionToken) {
      useExploreStore.getState().setWeather(null, LoadState.ERROR);
      showToast(toErrorMessage(error, '기상 예보를 불러오지 못했습니다.'), ToastLevel.WARNING);
    }
  }
};

/** 기상 기능이 풀렸을 때(구독 상태를 읽은 뒤·구독 시작): 현재 산의 예보를 아직 받지 않았으면 불러온다 */
export const loadWeatherIfAllowed = async (): Promise<void> => {
  const { mountain, weatherState } = useExploreStore.getState();

  if (!mountain || weatherState !== LoadState.IDLE || !isFeatureAvailable(PaidFeature.WEATHER)) {
    return;
  }

  await loadWeather(mountain, selectionToken);
};

/** 산 선택: 카메라 이동 → 등산로 네트워크·기상 예보·현장 사진 병렬 조회 */
export const selectMountain = async (mountain: Mountain, options: SelectOptions = {}): Promise<void> => {
  const { keepRoute = false, fly = true, protectPoints = [], shouldRecordRecent = true } = options;

  selectionToken += 1;

  const token = selectionToken;

  // 이용 지표 (F34): 직접 고른 산만 센다 (계획·코스를 열며 고른 산은 keepRoute)
  if (!keepRoute) {
    trackEvent(AnalyticsEvent.MOUNTAIN_SELECT, { mountainId: mountain.id });
  }

  useFlythroughStore.getState().exit();
  useExploreStore.getState().setMountain(mountain);
  useSelectionStore.getState().select({ type: ObjectType.MOUNTAIN, id: mountain.id });

  if (!keepRoute) {
    useRouteStore.getState().resetRoute();
    // 경로를 비우면 공유받은 계획도 닫히고, 아직 도착하지 않은 공유 링크 응답은 버린다 (F31)
    usePlanShareStore.getState().clearCurrent();
    beginRouteLoad();
  }

  if (fly) {
    flyToSummit(mountain.summit);
  }

  // 최근 본 산 기록 (임시 산(GPX·동서트레일) 제외, 실패는 조용히 무시)
  if (shouldRecordRecent) {
    void recordRecentMountain(mountain);
  }

  await Promise.all([loadTrailNetwork(mountain, token, protectPoints), loadWeather(mountain, token), loadPhotos(mountain, token)]);
};

export const searchPlaces = async (query: string): Promise<void> => {
  const trimmed = query.trim();

  searchToken += 1;

  const token = searchToken;

  if (!trimmed) {
    return;
  }

  useExploreStore.getState().setSearch([], LoadState.LOADING);

  try {
    const results = await window.hike.searchPlace(trimmed);

    if (token !== searchToken) {
      return;
    }

    useExploreStore.getState().setSearch(results, LoadState.READY);
  } catch (error) {
    if (token !== searchToken) {
      return;
    }

    // 지도 위 지명 검색(같은 간격 제한 공유)에 밀려 취소된 요청은 조용히 비운다
    if (isSupersededRequestError(error)) {
      useExploreStore.getState().setSearch([], LoadState.IDLE);

      return;
    }

    useExploreStore.getState().setSearch([], LoadState.ERROR);
    showToast(toErrorMessage(error, '지명 검색에 실패했습니다.'), ToastLevel.DANGER);
  }
};

/** 지명 검색 결과로 임시 Mountain 객체를 만든다 (고도는 DEM에서 샘플링) */
export const selectGeocodeResult = async (result: GeocodeResult): Promise<void> => {
  // 고도 샘플링 중에 다른 산을 고르면 그쪽이 이겨야 하므로 선택 번호를 먼저 올려 둔다
  selectionToken += 1;

  const token = selectionToken;
  let elevation = 0;

  try {
    const { elevations } = await elevationSampler.sampleElevations([result.point]);

    elevation = Math.max(0, Math.round(elevations[0] ?? 0));
  } catch {
    // 고도를 못 구하면 0(미상)으로 둔다
  }

  if (token !== selectionToken) {
    return;
  }

  const mountain: Mountain = {
    id: `geo-${result.id}`,
    name: result.name,
    elevation,
    region: result.label.split(',').slice(-3, -1).join(' ').trim() || result.category,
    summit: result.point,
  };

  useExploreStore.getState().setSearch([], LoadState.IDLE);
  await selectMountain(mountain);
};
