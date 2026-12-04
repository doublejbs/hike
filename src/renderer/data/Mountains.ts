import { CURATED_MOUNTAINS } from '@shared/data/CuratedMountains';
import KFS_MOUNTAIN_CATALOG from '@shared/data/KfsMountainCatalog.json';
import { mergeMountainCatalog, readCatalogMountains } from '@shared/domain/mountain/MountainCatalog';
import type { Mountain } from '@shared/model/Mountain';

/** 묶은 산림청 산 목록 형식이 깨졌을 때 — 큐레이션만 보여 준다 */
const handleInvalidCatalog = (): void => {
  console.warn('[RIDGELINE] 산림청 산 목록 형식이 올바르지 않아 큐레이션 명산만 사용합니다.');
};

/** 큐레이션 명산(기존 순서) + 산림청 산(고도 내림차순, 같으면 이름순) (F18) */
export const MOUNTAINS: Mountain[] = mergeMountainCatalog(
  CURATED_MOUNTAINS,
  readCatalogMountains(KFS_MOUNTAIN_CATALOG, handleInvalidCatalog),
);
