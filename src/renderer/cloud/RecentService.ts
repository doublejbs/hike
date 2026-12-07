import { isTransientMountainId } from '@shared/cloud/MountainCodec';
import type { RecentEntry } from '@shared/cloud/RecentList';
import { touchRecent } from '@shared/cloud/RecentList';
import type { Mountain } from '@shared/model/Mountain';
import { useRecentStore } from '@renderer/state/RecentStore';
import { reportCloudError } from './CloudErrorReporter';
import type { CloudSession } from './CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from './CloudSession';
import { onUserDataReset } from './UserDataReset';

/** 불러오기 중인 세션과 그동안 기록한 산 (응답에 다시 적용해 낙관적 변경이 덮이지 않게) */
let loadingSession: CloudSession | null = null;
let touchesDuringLoad: RecentEntry[] = [];

onUserDataReset(() => {
  loadingSession = null;
  touchesDuringLoad = [];
});

/** 서버 목록에 불러오는 동안의 기록을 순서대로 다시 적용한다 */
const applyTouches = (entries: RecentEntry[], touches: readonly RecentEntry[]): RecentEntry[] =>
  touches.reduce((list, touch) => touchRecent(list, touch.mountain, touch.viewedAt).list, entries);

/** 로그인 직후 서버의 최근 본 산을 불러온다. 불러오는 동안의 기록은 유지한다. 실패는 조용히 무시한다 */
export const loadRecent = async (): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  loadingSession = session;
  touchesDuringLoad = [];

  try {
    const entries = await session.mountains.listRecent();

    if (isActiveCloudSession(session) && loadingSession === session) {
      useRecentStore.getState().setEntries(applyTouches(entries, touchesDuringLoad));
    }
  } catch (error) {
    reportCloudError(error);
  } finally {
    if (loadingSession === session) {
      loadingSession = null;
      touchesDuringLoad = [];
    }
  }
};

/**
 * 산을 선택하면 최근 본 산 맨 앞에 기록한다(임시 산(GPX·동서트레일) 제외). 목록은 바로 바꾸고(로컬 시각은 이 기기 시계) 서버에는 upsert만 보낸다.
 * 서버의 viewed_at은 서버 트리거가 now()로 정하고, 계정당 20개를 넘는 오래된 행은 서버 트리거가 지운다(로컬 목록이 서버와 달라도 거부되지 않는다).
 * 실패는 조용히 무시한다(인증 만료만 보고).
 */
export const recordRecentMountain = async (mountain: Mountain): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session || isTransientMountainId(mountain.id)) {
    return;
  }

  const entry: RecentEntry = { mountain, viewedAt: new Date().toISOString() };

  useRecentStore
    .getState()
    .setEntries(touchRecent(useRecentStore.getState().entries, mountain, entry.viewedAt).list);

  if (loadingSession === session) {
    touchesDuringLoad.push(entry);
  }

  try {
    await session.mountains.upsertRecent(mountain);
  } catch (error) {
    if (isActiveCloudSession(session)) {
      reportCloudError(error);
    }
  }
};
