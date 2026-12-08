import type { ChangeEvent } from 'react';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LayerId } from '@renderer/model/LayerId';
import { isFieldReportEnabled } from '@renderer/service/FieldReportService';
import { MAX_EXAGGERATION, MIN_EXAGGERATION, useLayerStore } from '@renderer/state/LayerStore';
import { BaseMapSwitchView } from './BaseMapSwitchView';
import { SceneLayerControlView } from './SceneLayerControlView';

interface LayerRow {
  id: LayerId;
  label: string;
  source: string;
}

/** 배경 지도 행의 출처 열 (고른 배경에 따라 바뀐다) */
const BASE_MAP_SOURCES: Record<BaseMapId, string> = {
  [BaseMapId.SATELLITE]: 'Esri World Imagery',
  [BaseMapId.STANDARD]: 'OpenFreeMap',
};

const LAYER_ROWS: LayerRow[] = [
  { id: LayerId.SATELLITE, label: '배경 지도 표시', source: BASE_MAP_SOURCES[BaseMapId.SATELLITE] },
  { id: LayerId.PLACE_LABELS, label: '지명·도로명', source: 'OpenFreeMap' },
  { id: LayerId.TERRAIN, label: '3D 지형', source: 'Terrarium DEM' },
  { id: LayerId.HILLSHADE, label: '음영기복', source: 'Terrarium DEM' },
  { id: LayerId.TRAILS, label: '등산로', source: 'OSM · 산림청' },
  { id: LayerId.EAST_WEST_TRAIL, label: '동서트레일', source: '산림청 숲나들e' },
  { id: LayerId.POIS, label: '봉우리·시설', source: 'OSM · 산림청' },
  { id: LayerId.PHOTOS, label: '현장 사진', source: 'Wikimedia Commons' },
  { id: LayerId.FIELD_REPORTS, label: '현장 제보', source: '사용자 제보' },
  { id: LayerId.SKY, label: '하늘·안개', source: 'Atmosphere' },
];

/** 서버 설정이 없으면 현장 제보 행을 숨긴다 (F22) */
const VISIBLE_LAYER_ROWS = isFieldReportEnabled()
  ? LAYER_ROWS
  : LAYER_ROWS.filter((row) => row.id !== LayerId.FIELD_REPORTS);

export const LayerControlView = () => {
  const visibility = useLayerStore((state) => state.visibility);
  const exaggeration = useLayerStore((state) => state.exaggeration);
  const baseMap = useLayerStore((state) => state.baseMap);
  const toggleLayer = useLayerStore((state) => state.toggleLayer);
  const setExaggeration = useLayerStore((state) => state.setExaggeration);

  const handleExaggerationChange = (event: ChangeEvent<HTMLInputElement>) => {
    setExaggeration(Number(event.target.value));
  };

  const resolveSource = (row: LayerRow): string =>
    row.id === LayerId.SATELLITE ? BASE_MAP_SOURCES[baseMap] : row.source;

  return (
    <div className="layer-control">
      <BaseMapSwitchView />
      <ul className="list">
        {VISIBLE_LAYER_ROWS.map((row) => (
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
      <div className="slider-row">
        <div className="slider-row__header">
          <span className="slider-row__label">지형 과장</span>
          <span className="num slider-row__value">{exaggeration.toFixed(2)}×</span>
        </div>
        <input
          className="range"
          type="range"
          min={MIN_EXAGGERATION}
          max={MAX_EXAGGERATION}
          step={0.05}
          value={exaggeration}
          disabled={!visibility[LayerId.TERRAIN]}
          aria-label="지형 과장"
          onChange={handleExaggerationChange}
        />
        <div className="slider-row__scale num">
          <span>{MIN_EXAGGERATION.toFixed(1)}</span>
          <span>{MAX_EXAGGERATION.toFixed(1)}</span>
        </div>
      </div>
      <SceneLayerControlView />
    </div>
  );
};
