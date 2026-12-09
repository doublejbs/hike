import { LoadState } from '@renderer/model/LoadState';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { OFFLINE_PLAN_LIST_ERROR_NOTICE, OFFLINE_PLAN_LIST_NOTICE } from './OfflinePackDisplay';

/** 오프라인 팩 판단에 쓰는 값 (F32) */
export interface PlanListOfflineContext {
  /** 기기가 오프라인인지 (navigator.onLine) */
  isOffline: boolean;
  /** 이 계정에 보이는 완료된 오프라인 팩 수 */
  offlinePackCount: number;
}

const NO_OFFLINE_CONTEXT: PlanListOfflineContext = { isOffline: false, offlinePackCount: 0 };

/**
 * PlanStore의 목록 적재 상태(listState)·계획 수로 계획 탭 화면 상태를 정한다.
 * 읽기 전(IDLE)·처음 읽는 중은 LOADING, 이미 목록이 있는 상태의 다시 읽기는 목록을 그대로 보여 준다(READY).
 * 실패는 이전 목록이 있어도 ERROR — 낡은 목록을 최신처럼 보이지 않게 하고 다시 시도 버튼을 보인다.
 * 비로그인이면 목록 대신 로그인 안내(SIGNED_OUT)다 (F12-A).
 * 오프라인 팩(F32): 보이는 팩이 있고 기기가 오프라인이거나 목록 읽기가 실패했으면 팩에 든 계획 목록(OFFLINE_PACKS)을 먼저 보인다 —
 * 세션이 만료된 채(비로그인) 오프라인이어도 마찬가지다. 팩이 없으면 지금까지와 같다.
 */
export const resolvePlanListStatus = (
  listState: LoadState,
  planCount: number,
  isSignedIn: boolean,
  { isOffline, offlinePackCount }: PlanListOfflineContext = NO_OFFLINE_CONTEXT,
): MobilePlanListStatus => {
  if (offlinePackCount > 0 && (isOffline || (isSignedIn && listState === LoadState.ERROR))) {
    return MobilePlanListStatus.OFFLINE_PACKS;
  }

  if (!isSignedIn) {
    return MobilePlanListStatus.SIGNED_OUT;
  }

  if (listState === LoadState.ERROR) {
    return MobilePlanListStatus.ERROR;
  }

  if (listState === LoadState.READY) {
    return planCount > 0 ? MobilePlanListStatus.READY : MobilePlanListStatus.EMPTY;
  }

  if (listState === LoadState.LOADING && planCount > 0) {
    return MobilePlanListStatus.READY;
  }

  return MobilePlanListStatus.LOADING;
};

/** 오프라인 저장본 목록 머리 안내 */
export interface OfflinePlanListNotice {
  text: string;
  /** 온라인인데 목록 읽기가 실패했으면 다시 시도를 함께 보인다 */
  canRetry: boolean;
}

/** 오프라인 저장본 목록일 때만 안내 (아니면 null). 목록 읽기 실패(온라인)면 다시 시도 */
export const describeOfflinePlanListNotice = (
  status: MobilePlanListStatus,
  listState: LoadState,
  isOnline: boolean,
): OfflinePlanListNotice | null => {
  if (status !== MobilePlanListStatus.OFFLINE_PACKS) {
    return null;
  }

  if (isOnline && listState === LoadState.ERROR) {
    return { text: OFFLINE_PLAN_LIST_ERROR_NOTICE, canRetry: true };
  }

  return { text: OFFLINE_PLAN_LIST_NOTICE, canRetry: false };
};
