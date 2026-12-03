import { useEffect, useMemo, useRef } from 'react';
import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { LayerId } from '@renderer/model/LayerId';
import { LoadState } from '@renderer/model/LoadState';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { computeProfileKey } from '@renderer/util/ProfileKey';
import { createEmptyCollection } from './FeatureBuilders';
import type { MapLayerId } from './MapLayerId';
import type { MapSourceId } from './MapSourceId';
import { useSceneLayerVisibility } from './useSceneLayerVisibility';

/** 가상 등산 진입 직후 경로·토글 변화가 잇따를 때 한 번만 만들도록 이만큼 기다린 뒤 생성한다 (ms) */
const SCENE_BUILD_DEBOUNCE_MS = 300;

export interface SceneSourceBuildResult {
  collection: FeatureCollection;
  /** 상태 표시용 개수 (그루·동) */
  count: number;
  /** 상한·실패로 일부만 만들어졌는지 */
  isPartial: boolean;
}

/** 생성 상태 보고. result는 READY일 때만 있다 */
export type SceneSourceReporter<R extends SceneSourceBuildResult = SceneSourceBuildResult> = (
  state: LoadState,
  result?: R,
) => void;

/** 경로로 소스 데이터를 만든다. signal이 취소되면 결과는 버려진다 */
export type SceneSourceBuilder<R extends SceneSourceBuildResult = SceneSourceBuildResult> = (
  path: GeoPoint[],
  signal: AbortSignal,
) => Promise<R>;

interface SceneSourceBuildOptions<R extends SceneSourceBuildResult> {
  sourceId: MapSourceId;
  /** 레이어 패널 토글 */
  layerId: LayerId;
  /** 표시를 맡는 지도 레이어 (모듈 상수로 넘긴다) */
  mapLayers: MapLayerId[];
  /** 모듈 수준 함수로 넘긴다 (참조가 바뀌면 다시 만든다) */
  build: SceneSourceBuilder<R>;
  report: SceneSourceReporter<R>;
  /** 참이면 지도 레이어를 숨긴다 (소스 데이터는 그대로 만든다 — 다른 렌더러가 대신 그릴 때) */
  isMapLayerSuppressed?: boolean;
}

/**
 * 장면 입체 소스(나무·건물)를 가상 등산에 들어갔을 때(가상 등산 중 + 토글 켜짐) 지연 생성한다.
 * 같은 경로(프로파일 좌표 내용 키가 같음)면 가상 등산을 나갔다 들어와도, 경로를 다시 분석해 새 배열이 와도 다시 만들지 않는다.
 * 경로 내용이 바뀌면 이전 데이터를 바로 비운다. 가상 등산 종료·토글 끔·경로 변경 시 진행 중인 생성은 AbortController로 취소한다.
 */
export const useSceneSourceBuild = <R extends SceneSourceBuildResult>(
  map: MaplibreMap | null,
  { sourceId, layerId, mapLayers, build, report, isMapLayerSuppressed = false }: SceneSourceBuildOptions<R>,
): void => {
  const profile = useRouteStore((state) => state.profile);
  const profileKey = useMemo(() => computeProfileKey(profile), [profile]);
  const isActive = useFlythroughStore((state) => state.isActive);
  const isOn = useSceneLayerVisibility(map, layerId, mapLayers, isMapLayerSuppressed);
  /** 현재 소스 데이터가 만들어진 프로파일 내용 키 */
  const builtKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const source = map?.getSource<GeoJSONSource>(sourceId);

    if (!source || builtKeyRef.current === profileKey) {
      return undefined;
    }

    if (builtKeyRef.current !== null) {
      // 이전 경로의 데이터가 새 경로에 남지 않게 먼저 비운다
      source.setData(createEmptyCollection());
      builtKeyRef.current = null;
    }

    const path = useRouteStore.getState().profile.map((sample) => sample.point);

    if (path.length < 2 || !isActive || !isOn) {
      report(LoadState.IDLE);

      return undefined;
    }

    const controller = new AbortController();

    const handleBuild = async () => {
      try {
        const result = await build(path, controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        source.setData(result.collection);
        builtKeyRef.current = profileKey;
        report(LoadState.READY, result);
      } catch {
        if (!controller.signal.aborted) {
          report(LoadState.ERROR);
        }
      }
    };

    report(LoadState.LOADING);

    const timer = window.setTimeout(() => {
      void handleBuild();
    }, SCENE_BUILD_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [map, sourceId, profileKey, isActive, isOn, build, report]);
};
