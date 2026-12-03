import { useEffect, useMemo, useState } from 'react';
import type { Photo } from '@shared/model/Photo';
import { computeDistance, computeDistanceToPath } from '@shared/domain/geo/GeoMath';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useUiStore } from '@renderer/state/UiStore';
import { sampleProfileAt } from '@renderer/util/ProfileMath';

/** 현재 위치에서 카드로 보여줄 사진 최대 거리 (m) */
const CARD_RADIUS_METERS = 300;
/** 최근접 사진 재계산 최소 간격 (ms) */
const UPDATE_INTERVAL_MS = 250;
/** 이만큼 이상 움직이면(스크럽 등) 간격과 무관하게 바로 재계산한다 (m) */
const MOVE_THRESHOLD_METERS = 25;
/** 카드 거리 표시 반올림 단위 (m). 값이 이 단위로 바뀔 때만 다시 그린다 */
const DISTANCE_STEP_METERS = 10;

interface NearbyPhoto {
  photo: Photo;
  /** 현재 위치에서의 거리 (m, 반올림) */
  distance: number;
}

interface CardState {
  /** 지금 300 m 이내의 최근접 사진. 없으면 null (카드가 사라진다) */
  current: NearbyPhoto | null;
  /** 마지막으로 보여준 사진 (사라지는 동안 내용 유지) */
  last: NearbyPhoto | null;
}

const EMPTY_CARD: CardState = { current: null, last: null };

const isSameNearby = (a: NearbyPhoto | null, b: NearbyPhoto | null): boolean =>
  a === b || (a !== null && b !== null && a.photo.id === b.photo.id && a.distance === b.distance);

/**
 * 가상 등산 중 현재 위치 근처의 사진 카드 상태.
 * 경로 300 m 이내 후보는 경로·사진이 바뀔 때 한 번만 추리고, 최근접 계산은 250 ms 또는 25 m 이동마다 한다.
 * 프레임마다 바뀌는 진행 거리는 구독으로만 읽어 이 훅의 리렌더를 카드 내용이 바뀔 때로 한정한다.
 */
export const usePhotoCardState = () => {
  const photos = usePhotoStore((state) => state.photos);
  const profile = useRouteStore((state) => state.profile);
  const times = useRouteStore((state) => state.times);
  const [card, setCard] = useState<CardState>(EMPTY_CARD);

  const candidates = useMemo(() => {
    const points = profile.map((sample) => sample.point);

    return points.length >= 2
      ? photos.filter((photo) => computeDistanceToPath(photo.point, points) <= CARD_RADIUS_METERS)
      : [];
  }, [photos, profile]);

  useEffect(() => {
    let lastDistance = Number.NaN;
    let lastUpdatedAt = 0;
    let timerId: number | null = null;

    const applyNearby = (next: NearbyPhoto | null) => {
      setCard((previous) => {
        if (isSameNearby(previous.current, next)) {
          return previous;
        }

        return { current: next, last: next ?? previous.last };
      });
    };

    const updateNearest = () => {
      timerId = null;

      const { distance } = useFlythroughStore.getState();
      const sample = sampleProfileAt(profile, times, distance);

      lastDistance = distance;
      lastUpdatedAt = performance.now();

      if (!sample) {
        applyNearby(null);

        return;
      }

      let nearest: NearbyPhoto | null = null;

      for (const photo of candidates) {
        const meters = computeDistance(sample.point, photo.point);

        if (meters <= CARD_RADIUS_METERS && (!nearest || meters < nearest.distance)) {
          nearest = { photo, distance: meters };
        }
      }

      applyNearby(
        nearest
          ? {
              photo: nearest.photo,
              distance: Math.round(nearest.distance / DISTANCE_STEP_METERS) * DISTANCE_STEP_METERS,
            }
          : null,
      );
    };

    const handleDistanceChange = (distance: number) => {
      const elapsed = performance.now() - lastUpdatedAt;

      if (Math.abs(distance - lastDistance) > MOVE_THRESHOLD_METERS || elapsed >= UPDATE_INTERVAL_MS) {
        if (timerId !== null) {
          window.clearTimeout(timerId);
        }

        updateNearest();

        return;
      }

      // 마지막 변화도 놓치지 않도록 남은 간격 뒤에 한 번 더 계산한다
      if (timerId === null) {
        timerId = window.setTimeout(updateNearest, UPDATE_INTERVAL_MS - elapsed);
      }
    };

    updateNearest();

    const unsubscribe = useFlythroughStore.subscribe((state, previous) => {
      if (state.distance !== previous.distance) {
        handleDistanceChange(state.distance);
      }
    });

    return () => {
      unsubscribe();

      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [candidates, profile, times]);

  const handleSelect = () => {
    const photo = card.current?.photo;

    if (!photo) {
      return;
    }

    useFlythroughStore.getState().setPlaying(false);
    useSelectionStore.getState().select({ type: ObjectType.PHOTO, id: photo.id });
    useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
  };

  return { nearby: card.current ?? card.last, isVisible: card.current !== null, handleSelect };
};
