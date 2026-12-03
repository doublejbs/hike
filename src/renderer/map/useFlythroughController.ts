import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { FLYTHROUGH_STEP_METERS, useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { fitToPath } from './CameraMoves';
import { FlythroughController } from './FlythroughController';

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

/** 가상 등산 활성화 시 컨트롤러를 시작하고, 종료·언마운트 시 RAF와 리스너를 정리한다 */
export const useFlythroughController = (map: MaplibreMap | null): void => {
  const isActive = useFlythroughStore((state) => state.isActive);

  useEffect(() => {
    if (!map || !isActive) {
      return undefined;
    }

    const controller = new FlythroughController(map);

    controller.start();

    return () => {
      controller.stop();

      const path = useRouteStore.getState().path;

      if (path.length >= 2) {
        fitToPath(path);
      }
    };
  }, [map, isActive]);

  useEffect(() => {
    if (!isActive) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }

      const store = useFlythroughStore.getState();
      const total = useRouteStore.getState().profile.at(-1)?.distance ?? 0;

      if (event.key === ' ') {
        event.preventDefault();
        store.togglePlaying();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        store.setDistance(Math.min(total, store.distance + FLYTHROUGH_STEP_METERS));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        store.setDistance(store.distance - FLYTHROUGH_STEP_METERS);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        store.exit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActive]);
};
