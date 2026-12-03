import { LayerId } from '@renderer/model/LayerId';
import { LoadState } from '@renderer/model/LoadState';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useSceneStore } from '@renderer/state/SceneStore';

interface SceneRow {
  id: LayerId;
  label: string;
  source: string;
}

const SCENE_ROWS: SceneRow[] = [
  { id: LayerId.TREES, label: '나무', source: 'Esri 식생 샘플' },
  { id: LayerId.BUILDINGS, label: '건물', source: 'OSM Overpass' },
  { id: LayerId.SCENE_LIGHTING, label: '시간대 조명', source: '태양 위치' },
  { id: LayerId.WEATHER_EFFECT, label: '날씨 효과', source: 'Open-Meteo' },
];

interface LoadSummary {
  state: LoadState;
  count: number;
  unit: string;
  /** 일부만 만들어졌을 때 붙이는 설명. null이면 전부 */
  partialNote: string | null;
}

const describeLoad = ({ state, count, unit, partialNote }: LoadSummary, fallback: string): string => {
  if (state === LoadState.LOADING) {
    return '생성 중…';
  }

  if (state === LoadState.ERROR) {
    return '불러오기 실패';
  }

  if (state === LoadState.READY) {
    const summary = `${count.toLocaleString('en-US')} ${unit}`;

    return partialNote ? `${summary} · ${partialNote}` : summary;
  }

  return fallback;
};

/** 레이어 패널 "장면" 묶음: 가상 등산 중에만 적용되는 사실감 토글 */
export const SceneLayerControlView = () => {
  const visibility = useLayerStore((state) => state.visibility);
  const toggleLayer = useLayerStore((state) => state.toggleLayer);
  const treeState = useSceneStore((state) => state.treeState);
  const treeCount = useSceneStore((state) => state.treeCount);
  const isTreePartial = useSceneStore((state) => state.isTreePartial);
  const buildingState = useSceneStore((state) => state.buildingState);
  const buildingCount = useSceneStore((state) => state.buildingCount);
  const isBuildingPartial = useSceneStore((state) => state.isBuildingPartial);

  const resolveSource = (row: SceneRow): string => {
    if (row.id === LayerId.TREES) {
      // 긴 경로는 위성영상 타일 상한(64장) 때문에 뒤쪽 구간에 나무가 없을 수 있다
      return describeLoad(
        { state: treeState, count: treeCount, unit: '그루', partialNote: isTreePartial ? '일부 구간만' : null },
        row.source,
      );
    }

    if (row.id === LayerId.BUILDINGS) {
      return describeLoad(
        { state: buildingState, count: buildingCount, unit: '동', partialNote: isBuildingPartial ? '상한 도달' : null },
        row.source,
      );
    }

    return row.source;
  };

  return (
    <div className="layer-group">
      <div className="layer-group__header">
        <span className="caps">장면</span>
        <span className="layer-group__hint">가상 등산 중에만 적용</span>
      </div>
      <ul className="list">
        {SCENE_ROWS.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className="layer-row"
              role="switch"
              aria-checked={visibility[row.id]}
              onClick={() => toggleLayer(row.id)}
            >
              <span className={`switch${visibility[row.id] ? ' switch--on' : ''}`} />
              <span className="layer-row__label">{row.label}</span>
              <span className="layer-row__source">{resolveSource(row)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
