import { AccountStatus } from '@renderer/model/AccountStatus';

/**
 * 앱 게이트의 대기 화면 여부: 첫 세션 확인이 끝나기 전에만 보인다 (F12-A).
 * 시작 실패 뒤 로그인 버튼 등으로 다시 시작해 CHECKING이 되어도 본 화면(그리던 경로)과 로그인 창을 내리지 않는다.
 */
export const shouldShowSessionSplash = (status: AccountStatus, hasCheckedSession: boolean): boolean =>
  status === AccountStatus.CHECKING && !hasCheckedSession;
