import { LoadState } from '@renderer/model/LoadState';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';

/**
 * PlanStore의 목록 적재 상태(listState)·계획 수로 계획 탭 화면 상태를 정한다.
 * 읽기 전(IDLE)·처음 읽는 중은 LOADING, 이미 목록이 있는 상태의 다시 읽기는 목록을 그대로 보여 준다(READY).
 * 실패는 이전 목록이 있어도 ERROR — 낡은 목록을 최신처럼 보이지 않게 하고 다시 시도 버튼을 보인다.
 * 비로그인이면 목록 대신 로그인 안내(SIGNED_OUT)다 (F12-A).
 */
export const resolvePlanListStatus = (
  listState: LoadState,
  planCount: number,
  isSignedIn: boolean,
): MobilePlanListStatus => {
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
