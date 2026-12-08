import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { isTransientMountainId } from '@shared/cloud/MountainCodec';
import { FAVORITE_LIMIT, isFavoriteLimitReached } from '@shared/cloud/RecentList';
import type { Mountain } from '@shared/model/Mountain';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { showToast } from '@renderer/state/ToastStore';
import { reportCloudError } from './CloudErrorReporter';
import { describeCloudFailure } from './CloudRequestError';
import type { CloudSession } from './CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from './CloudSession';
import { FAVORITE_LOGIN_REASON } from './LoginReason';
import { onUserDataReset } from './UserDataReset';

const LIMIT_MESSAGE = `즐겨찾기는 최대 ${FAVORITE_LIMIT}개까지 저장할 수 있습니다. 다른 산을 해제한 뒤 추가해 주세요.`;
const ADD_FAILED_MESSAGE = '즐겨찾기에 추가하지 못했습니다.';
const REMOVE_FAILED_MESSAGE = '즐겨찾기를 해제하지 못했습니다.';
const LOAD_FAILED_MESSAGE = '즐겨찾기를 불러오지 못했습니다.';

/** 불러오는 동안 생긴 낙관적 변경 (응답에 다시 적용한다) */
interface FavoriteChange {
  mountain: Mountain;
  isAdded: boolean;
}

/** 서버 응답을 기다리는 산 id (연타 무시) */
const pendingIds = new Set<string>();
/** 불러오기 중인 세션과 그동안의 변경 (id별 마지막 변경, 일어난 순서) */
let loadingSession: CloudSession | null = null;
const changesDuringLoad = new Map<string, FavoriteChange>();

onUserDataReset(() => {
  pendingIds.clear();
  loadingSession = null;
  changesDuringLoad.clear();
});

/** 즐겨찾기할 수 있는 산인지 (임시 산(GPX·동서트레일) 제외) */
export const canFavoriteMountain = (mountain: Mountain): boolean => !isTransientMountainId(mountain.id);

const getFavorites = (): Mountain[] => useFavoriteStore.getState().favorites;

const setFavorites = (favorites: Mountain[]): void => {
  useFavoriteStore.getState().setFavorites(favorites);
};

/** 처리 중 표시를 화면 스토어에도 반영한다 */
const publishPendingIds = (): void => {
  useFavoriteStore.getState().setPendingIds([...pendingIds]);
};

/** 불러오는 중이면 변경을 기억한다 (같은 id는 마지막 변경만, 순서는 맨 뒤로) */
const noteChange = (session: CloudSession, mountain: Mountain, isAdded: boolean): void => {
  if (loadingSession !== session) {
    return;
  }

  changesDuringLoad.delete(mountain.id);
  changesDuringLoad.set(mountain.id, { mountain, isAdded });
};

/** 변경이 실패해 되돌렸으면 서버 응답을 그대로 따른다 */
const forgetChange = (session: CloudSession, mountainId: string): void => {
  if (loadingSession === session) {
    changesDuringLoad.delete(mountainId);
  }
};

/** 서버 목록에 불러오는 동안의 변경을 일어난 순서대로 다시 적용한다 (추가는 맨 앞, 해제는 제거) */
const applyChanges = (favorites: Mountain[]): Mountain[] => {
  let result = favorites;

  for (const change of changesDuringLoad.values()) {
    result = result.filter((favorite) => favorite.id !== change.mountain.id);

    if (change.isAdded) {
      result = [change.mountain, ...result];
    }
  }

  return result;
};

/** 로그인 직후 서버의 즐겨찾기를 불러온다. 불러오는 동안의 변경은 유지한다. 실패하면 안내만 하고 목록을 유지한다 */
export const loadFavorites = async (): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  loadingSession = session;
  changesDuringLoad.clear();

  try {
    const favorites = await session.mountains.listFavorites();

    if (isActiveCloudSession(session) && loadingSession === session) {
      setFavorites(applyChanges(favorites));
    }
  } catch (error) {
    if (isActiveCloudSession(session) && reportCloudError(error) !== CloudErrorKind.AUTH_EXPIRED) {
      showToast(describeCloudFailure(error, LOAD_FAILED_MESSAGE), ToastLevel.WARNING);
    }
  } finally {
    if (loadingSession === session) {
      loadingSession = null;
      changesDuringLoad.clear();
    }
  }
};

const addFavorite = async (session: CloudSession, mountain: Mountain): Promise<void> => {
  if (isFavoriteLimitReached(getFavorites().length)) {
    showToast(LIMIT_MESSAGE, ToastLevel.WARNING);

    return;
  }

  setFavorites([mountain, ...getFavorites()]);
  noteChange(session, mountain, true);

  try {
    await session.mountains.addFavorite(mountain);
  } catch (error) {
    if (!isActiveCloudSession(session)) {
      return;
    }

    setFavorites(getFavorites().filter((favorite) => favorite.id !== mountain.id));
    forgetChange(session, mountain.id);

    const kind = reportCloudError(error);

    if (kind === CloudErrorKind.LIMIT_EXCEEDED) {
      showToast(LIMIT_MESSAGE, ToastLevel.WARNING);
    } else if (kind !== CloudErrorKind.AUTH_EXPIRED) {
      showToast(describeCloudFailure(error, ADD_FAILED_MESSAGE), ToastLevel.DANGER);
    }
  }
};

/**
 * 해제를 되돌릴 자리: 해제 전 목록에서 그 산 뒤에 있던 산 중 지금도 남아 있는 첫 산 앞.
 * 그 사이 앞쪽에 추가·삭제가 있어도(예전 index와 달리) 원래 이웃 관계를 지킨다. 없으면 맨 뒤.
 */
const restoreRemoved = (
  current: Mountain[],
  removed: Mountain,
  laterIds: ReadonlySet<string>,
): Mountain[] => {
  const position = current.findIndex((favorite) => laterIds.has(favorite.id));

  if (position < 0) {
    return [...current, removed];
  }

  return [...current.slice(0, position), removed, ...current.slice(position)];
};

const removeFavorite = async (session: CloudSession, mountain: Mountain): Promise<void> => {
  const before = getFavorites();
  const index = before.findIndex((favorite) => favorite.id === mountain.id);
  const removed = before[index];
  const laterIds = new Set(before.slice(index + 1).map((favorite) => favorite.id));

  setFavorites(before.filter((favorite) => favorite.id !== mountain.id));
  noteChange(session, mountain, false);

  try {
    await session.mountains.removeFavorite(mountain.id);
  } catch (error) {
    if (!isActiveCloudSession(session)) {
      return;
    }

    const current = getFavorites();

    if (removed && !current.some((favorite) => favorite.id === removed.id)) {
      setFavorites(restoreRemoved(current, removed, laterIds));
    }

    forgetChange(session, mountain.id);

    if (reportCloudError(error) !== CloudErrorKind.AUTH_EXPIRED) {
      showToast(describeCloudFailure(error, REMOVE_FAILED_MESSAGE), ToastLevel.DANGER);
    }
  }
};

/** 별 버튼: 낙관적으로 먼저 바꾸고, 서버 요청이 실패하면 되돌린 뒤 안내한다. 처리 중인 산은 무시한다 */
export const toggleFavorite = async (mountain: Mountain): Promise<void> => {
  const session = getActiveCloudSession();

  if (!canFavoriteMountain(mountain) || pendingIds.has(mountain.id)) {
    return;
  }

  // 비로그인이면 맥락 안내와 함께 로그인 창을 연다 (F12-A)
  if (!session) {
    useAccountStore.getState().openLoginDialog(FAVORITE_LOGIN_REASON);

    return;
  }

  const isFavorite = getFavorites().some((favorite) => favorite.id === mountain.id);

  pendingIds.add(mountain.id);
  publishPendingIds();

  try {
    await (isFavorite ? removeFavorite(session, mountain) : addFavorite(session, mountain));
  } finally {
    // 계정이 바뀌었으면 초기화가 이미 비웠다 — 새 계정의 처리 중 표시를 건드리지 않는다
    if (isActiveCloudSession(session)) {
      pendingIds.delete(mountain.id);
      publishPendingIds();
    }
  }
};
