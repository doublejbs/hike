import { isAppReturnRedirectUrl } from '@shared/cloud/OAuthCallback';
import { discardLoginDraft, readLoginDraftStorage, saveLoginDraft, takeLoginDraft } from '@renderer/cloud/LoginDraft';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';
import { ensureFeaturedCourses } from './FeaturedCourseService';
import { buildLoginDraft, loadLoginDraft } from './PlanService';

/** 지도가 준비되기를 기다리는 최대 시간 (ms) — 넘으면 다시 열지 않는다 */
const MAP_READY_TIMEOUT_MS = 20_000;

const RESTORED_MESSAGE = '로그인 전에 작업하던 경로를 다시 열었습니다.';

/** 로그인이 페이지 이동인지 (웹). 앱으로 돌아오는 redirect(데스크탑 루프백·모바일 딥링크)면 화면이 유지되므로 false */
const readIsPageReloadLogin = async (): Promise<boolean> => {
  try {
    return !isAppReturnRedirectUrl(await window.hike.getOAuthRedirectUrl());
  } catch {
    return false;
  }
};

/**
 * 소셜 로그인을 시작하기 직전에 부른다: 로그인이 페이지 이동이면 지금 경로를 탭에 보관한다.
 * 경로가 없거나 페이지 이동이 아니면 예전 보관본만 지운다
 */
export const keepRouteForLogin = async (): Promise<void> => {
  const storage = readLoginDraftStorage();
  const draft = (await readIsPageReloadLogin()) ? buildLoginDraft() : null;

  if (draft === null) {
    discardLoginDraft(storage);

    return;
  }

  saveLoginDraft(storage, draft, Date.now());
};

/** 보관본을 버린다 (로그인 창을 닫았거나 로그인을 취소했다) */
export const dropRouteForLogin = (): void => {
  discardLoginDraft(readLoginDraftStorage());
};

/** 지도가 준비되면 true, 시간 안에 준비되지 않으면 false */
const waitForMapReady = (): Promise<boolean> =>
  new Promise((resolve) => {
    if (useMapStatusStore.getState().isMapReady) {
      resolve(true);

      return;
    }

    const finish = (isReady: boolean) => {
      window.clearTimeout(timer);
      unsubscribe();
      resolve(isReady);
    };
    const unsubscribe = useMapStatusStore.subscribe((state) => {
      if (state.isMapReady) {
        finish(true);
      }
    });
    const timer = window.setTimeout(() => finish(false), MAP_READY_TIMEOUT_MS);
  });

/**
 * 본 화면이 마운트될 때 한 번: 로그인 전에 보관한 경로가 있으면 다시 연다.
 * 그 사이 다른 경로가 열렸으면(공유 링크 등) 건드리지 않는다
 */
export const restoreRouteAfterLogin = async (): Promise<void> => {
  const draft = takeLoginDraft(readLoginDraftStorage(), Date.now());

  if (draft === null) {
    return;
  }

  if (draft.featuredCourseId !== null) {
    await ensureFeaturedCourses();
  }

  if (!(await waitForMapReady()) || useRouteStore.getState().waypoints.length > 0) {
    return;
  }

  if (await loadLoginDraft(draft)) {
    showToast(RESTORED_MESSAGE, ToastLevel.SUCCESS);
  }
};
