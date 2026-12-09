import { isEastWestTrailData } from '@shared/domain/eastwesttrail/EastWestTrail';
import { LoadState } from '@renderer/model/LoadState';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { refreshRoutingGraph } from './RoutingGraph';

/** 동서트레일 JSON을 읽어 오는 함수 (테스트에서 바꿔 끼운다) */
export type EastWestTrailImporter = () => Promise<unknown>;

const INVALID_DATA_WARNING = '[RIDGELINE] 동서트레일 데이터 형식이 올바르지 않아 빈 목록으로 둡니다.';
const IMPORT_FAILED_WARNING = '[RIDGELINE] 동서트레일 데이터를 불러오지 못해 빈 목록으로 둡니다.';

/** 앱에 묶은 JSON — 별도 청크로 나뉘어 처음 필요할 때만 받는다 */
const importBundledData: EastWestTrailImporter = async () =>
  (await import('@shared/data/EastWestTrail.json')).default;

/** 진행 중인 불러오기 (동시 호출을 하나로 묶는다) */
let pendingLoad: Promise<void> | null = null;

const readSections = async (importData: EastWestTrailImporter): Promise<void> => {
  const store = useEastWestTrailStore.getState();

  store.setLoadState(LoadState.LOADING);

  try {
    const data = await importData();

    if (!isEastWestTrailData(data)) {
      console.warn(INVALID_DATA_WARNING);
      useEastWestTrailStore.getState().setSections([], LoadState.ERROR);

      return;
    }

    useEastWestTrailStore.getState().setSections(data.sections, LoadState.READY);
    // 경로 작성 그래프에 동서트레일 선형을 더한다
    refreshRoutingGraph();
  } catch (error) {
    console.warn(IMPORT_FAILED_WARNING, error);
    useEastWestTrailStore.getState().setSections([], LoadState.ERROR);
  }
};

/**
 * 동서트레일 데이터를 처음 필요할 때 불러온다 (F19 — 레이어가 켜진 채 지도가 준비됐을 때, 또는 섹션을 처음 열 때).
 * 이미 READY면 아무것도 하지 않고, 진행 중이면 그 불러오기를 기다린다. 실패(ERROR) 뒤에는 다시 시도한다.
 * 형식이 깨졌거나 읽지 못하면 `[RIDGELINE]` 경고를 남기고 빈 목록으로 둔다(예외를 던지지 않는다).
 */
export const loadEastWestTrail = async (
  importData: EastWestTrailImporter = importBundledData,
): Promise<void> => {
  if (pendingLoad) {
    return pendingLoad;
  }

  if (useEastWestTrailStore.getState().loadState === LoadState.READY) {
    return;
  }

  pendingLoad = readSections(importData);

  try {
    await pendingLoad;
  } finally {
    pendingLoad = null;
  }
};
