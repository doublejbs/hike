import { useMemo } from 'react';
import { canFavoriteMountain, toggleFavorite } from '@renderer/cloud/FavoriteService';
import type { ObjectRef } from '@renderer/model/ObjectRef';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { flyToPoint } from '@renderer/map/CameraMoves';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import type { ObjectLink } from '@renderer/service/ObjectModel';
import { describeObject } from '@renderer/service/ObjectModel';

export const useObjectTabState = () => {
  const selected = useSelectionStore((state) => state.selected);
  const select = useSelectionStore((state) => state.select);
  const mountain = useExploreStore((state) => state.mountain);
  const network = useExploreStore((state) => state.network);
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

  const description = useMemo(() => {
    // 선택이 없으면 현재 산을 보여준다
    const ref: ObjectRef | null = selected ?? (mountain ? { type: ObjectType.MOUNTAIN, id: mountain.id } : null);

    return ref
      ? describeObject(ref, {
          mountain,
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

  const handleToggleFavorite = () => {
    if (favoriteMountain) {
      void toggleFavorite(favoriteMountain);
    }
  };

  const handleSelectLink = (link: ObjectLink) => {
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
    description,
    favoriteMountain,
    isFavorite,
    isFavoriteBusy,
    handleToggleFavorite,
    handleSelectLink,
    handleFlyTo,
    handleOpenExternal,
    handleOpenLicense,
  };
};
