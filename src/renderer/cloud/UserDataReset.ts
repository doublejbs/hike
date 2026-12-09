import { LoadState } from '@renderer/model/LoadState';
import { useDeviceImportStore } from '@renderer/state/DeviceImportStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRecentStore } from '@renderer/state/RecentStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { clearToasts } from '@renderer/state/ToastStore';

type ResetListener = () => void;

const listeners = new Set<ResetListener>();

/** 초기화 때 함께 부를 처리(진행 중인 조회 무효화 등)를 등록한다. 해제 함수를 돌려준다 */
export const onUserDataReset = (listener: ResetListener): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * 로그아웃·계정 전환 시 사용자 데이터 스토어를 비운다:
 * 계획 목록·즐겨찾기·최근 본 산·가져오기 배너·현재 경로·공유 상태(F31)·선택·탐색 결과·사진·가상 등산·레이어 설정·구독 상태(구독 화면 포함)·토스트.
 */
export const resetUserData = (): void => {
  usePlanStore.getState().setPlans([], LoadState.IDLE);
  useFavoriteStore.getState().resetFavorites();
  useRecentStore.getState().resetRecent();
  useDeviceImportStore.getState().hide();
  useFlythroughStore.getState().exit();
  useRouteStore.getState().resetRoute();
  useRouteStore.getState().setEditing(false);
  usePlanShareStore.getState().reset();
  useSelectionStore.getState().select(null);
  useExploreStore.getState().resetExplore();
  usePhotoStore.getState().setPhotos([], LoadState.IDLE);
  useLayerStore.getState().resetLayers();
  useSubscriptionStore.getState().reset();
  clearToasts();

  for (const listener of listeners) {
    listener();
  }
};
