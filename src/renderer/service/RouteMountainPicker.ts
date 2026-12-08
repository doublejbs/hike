import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { MOUNTAINS } from '@renderer/data/Mountains';
import { POI_OBJECT_TYPE } from '@renderer/data/ObjectCatalog';
import { ObjectType } from '@renderer/model/ObjectType';
import { getMap } from '@renderer/map/MapRegistry';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { selectMountain } from './MountainService';
import type { ParentMountainTarget } from './ParentMountain';
import { findParentMountain } from './ParentMountain';

/** 고른 객체가 없을 때 지도 화면 중심에서 정상을 찾는 최대 거리 (m) */
export const ROUTE_MOUNTAIN_SEARCH_METERS = 10_000;

/** 경로 작성에 쓸 산을 자동으로 찾지 못했을 때 안내 */
export const ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE = '근처에서 산을 찾지 못했습니다. 산을 먼저 선택하세요.';

const POI_OBJECT_TYPES = new Set<ObjectType>(Object.values(POI_OBJECT_TYPE));

/**
 * 경로 작성 기준 산 (F26).
 * 대상(등산로·POI)이 있으면 그 상위 산(F25 규칙, 5 km). 대상이 없거나 그 상위 산이 없으면 화면 중심에서 정상이 가장 가까운 산(10 km). 없으면 null
 */
export const pickRouteMountain = (
  target: ParentMountainTarget | null,
  center: GeoPoint | null,
  mountains: Mountain[],
): Mountain | null => {
  const parent = target ? findParentMountain(target, mountains, null) : null;

  if (parent) {
    return parent;
  }

  if (!center) {
    return null;
  }

  return findParentMountain({ points: [center] }, mountains, null, ROUTE_MOUNTAIN_SEARCH_METERS);
};

/** 지금 고른 등산로·POI (네트워크에 없거나 다른 객체면 null) */
export const readSelectedRouteTarget = (): ParentMountainTarget | null => {
  const { selected } = useSelectionStore.getState();
  const { network } = useExploreStore.getState();

  if (!selected || !network) {
    return null;
  }

  if (selected.type === ObjectType.TRAIL) {
    const trail = network.trails.find((candidate) => candidate.id === selected.id);

    return trail ? { id: trail.id, points: trail.points } : null;
  }

  if (POI_OBJECT_TYPES.has(selected.type)) {
    const poi = network.pois.find((candidate) => candidate.id === selected.id);

    return poi ? { points: [poi.point] } : null;
  }

  return null;
};

const readMapCenter = (): GeoPoint | null => {
  const center = getMap()?.getCenter();

  return center ? { lng: center.lng, lat: center.lat } : null;
};

/**
 * 산을 고르지 않은 채 경로 작성을 시작할 때 산을 자동으로 고른다 (F26).
 * 경로·화면 영역 칸은 유지하고(keepRoute, 카메라 이동 없음, 기준 대상이 지나는 칸은 화면 밖이어도 남긴다) 원래 선택(등산로·POI)을 되돌린다. 산을 찾았으면 true
 */
export const selectRouteMountain = (target: ParentMountainTarget | null): boolean => {
  const mountain = pickRouteMountain(target, readMapCenter(), MOUNTAINS);

  if (!mountain) {
    return false;
  }

  const { selected, select } = useSelectionStore.getState();

  void selectMountain(mountain, { keepRoute: true, fly: false, protectPoints: target?.points ?? [] });

  if (selected) {
    select(selected);
  }

  return true;
};
