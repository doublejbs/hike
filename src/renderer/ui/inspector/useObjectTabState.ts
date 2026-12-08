import { useMemo } from 'react';
import { canFavoriteMountain, toggleFavorite } from '@renderer/cloud/FavoriteService';
import { MOUNTAINS } from '@renderer/data/Mountains';
import type { ObjectRef } from '@renderer/model/ObjectRef';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { flyToPoint } from '@renderer/map/CameraMoves';
import { selectCanStartRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import type { ObjectLink } from '@renderer/service/ObjectModel';
import { describeObject } from '@renderer/service/ObjectModel';
import { selectMountain } from '@renderer/service/MountainService';
import { createRouteFromTrail } from '@renderer/service/RouteService';

export const useObjectTabState = () => {
  const selected = useSelectionStore((state) => state.selected);
  const select = useSelectionStore((state) => state.select);
  const mountain = useExploreStore((state) => state.mountain);
  const network = useExploreStore((state) => state.network);
  const canStartRoute = useExploreStore(selectCanStartRoute);
  const waypoints = useRouteStore((state) => state.waypoints);
  const profile = useRouteStore((state) => state.profile);
  const waypointDistances = useRouteStore((state) => state.waypointDistances);
  const stats = useRouteStore((state) => state.stats);
  const maxSacScale = useRouteStore((state) => state.maxSacScale);
  const routeName = useRouteStore((state) => state.name);
  const photos = usePhotoStore((state) => state.photos);
  const photosState = usePhotoStore((state) => state.photosState);
  const favorites = useFavoriteStore((state) => state.favorites);
  const pendingFavoriteIds = useFavoriteStore((state) => state.pendingIds);
  // 현장 제보(F22)를 골랐으면 제보 전용 화면을 보여 준다 (지도 이동으로 목록에서 빠지면 null)
  const fieldReport = useFieldReportStore((state) =>
    selected?.type === ObjectType.FIELD_REPORT
      ? (state.reports.find((report) => report.id === selected.id) ?? null)
      : null,
  );

  const description = useMemo(() => {
    // 선택이 없으면 현재 산을 보여준다
    const ref: ObjectRef | null = selected ?? (mountain ? { type: ObjectType.MOUNTAIN, id: mountain.id } : null);

    return ref
      ? describeObject(ref, {
          mountain,
          mountains: MOUNTAINS,
          network,
          waypoints,
          profile,
          waypointDistances,
          stats,
          maxSacScale,
          routeName,
          photos,
          photosState,
        })
      : null;
  }, [selected, mountain, network, waypoints, profile, waypointDistances, stats, maxSacScale, routeName, photos, photosState]);

  // 산 객체가 현재 산이고 즐겨찾기할 수 있으면 별 토글을 보여준다 (임시 산(GPX·동서트레일) 제외)
  const favoriteMountain =
    description?.ref.type === ObjectType.MOUNTAIN && mountain?.id === description.ref.id && canFavoriteMountain(mountain)
      ? mountain
      : null;
  const isFavorite = favoriteMountain !== null && favorites.some((favorite) => favorite.id === favoriteMountain.id);
  const isFavoriteBusy = favoriteMountain !== null && pendingFavoriteIds.includes(favoriteMountain.id);

  // 등산로 객체면 "이 등산로로 경로 만들기"를 보여 준다 (F26)
  const routeTrailId = description?.ref.type === ObjectType.TRAIL ? description.ref.id : null;
  const canCreateRouteFromTrail = routeTrailId !== null && canStartRoute;

  const handleCreateRouteFromTrail = () => {
    if (routeTrailId) {
      createRouteFromTrail(routeTrailId);
    }
  };

  const handleToggleFavorite = () => {
    if (favoriteMountain) {
      void toggleFavorite(favoriteMountain);
    }
  };

  const handleSelectLink = (link: ObjectLink) => {
    // 다른 산의 상위 산 링크는 산 검색과 같이 그 산을 고른다 (F25)
    const otherMountain =
      link.ref.type === ObjectType.MOUNTAIN && link.ref.id !== mountain?.id
        ? MOUNTAINS.find((candidate) => candidate.id === link.ref.id)
        : undefined;

    if (otherMountain) {
      void selectMountain(otherMountain);

      return;
    }

    select(link.ref);
    flyToPoint(link.point);
  };

  const handleFlyTo = () => {
    if (description?.point) {
      flyToPoint(description.point);
    }
  };

  const openUrl = async (url: string) => {
    try {
      await window.hike.openExternal(url);
    } catch (error) {
      showToast(toErrorMessage(error, '브라우저를 열지 못했습니다.'), ToastLevel.DANGER);
    }
  };

  const handleOpenExternal = async () => {
    if (description) {
      await openUrl(description.externalUrl);
    }
  };

  const handleOpenLicense = async () => {
    const licenseUrl = description?.photo?.licenseUrl;

    if (licenseUrl) {
      await openUrl(licenseUrl);
    }
  };

  return {
    fieldReport,
    description,
    favoriteMountain,
    isFavorite,
    isFavoriteBusy,
    isTrail: routeTrailId !== null,
    canCreateRouteFromTrail,
    handleCreateRouteFromTrail,
    handleToggleFavorite,
    handleSelectLink,
    handleFlyTo,
    handleOpenExternal,
    handleOpenLicense,
  };
};
