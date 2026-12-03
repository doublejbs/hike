import type { ChangeEvent } from 'react';
import { LayerId } from '@renderer/model/LayerId';
import { MAX_EXAGGERATION, MIN_EXAGGERATION, useLayerStore } from '@renderer/state/LayerStore';
import { SceneLayerControlView } from './SceneLayerControlView';

interface LayerRow {
  id: LayerId;
  label: string;
  source: string;
}

const LAYER_ROWS: LayerRow[] = [
  { id: LayerId.SATELLITE, label: '위성영상', source: 'Esri World Imagery' },
  { id: LayerId.TERRAIN, label: '3D 지형', source: 'Terrarium DEM' },
  { id: LayerId.HILLSHADE, label: '음영기복', source: 'Terrarium DEM' },
  { id: LayerId.TRAILS, label: '등산로', source: 'OSM Overpass' },
  { id: LayerId.POIS, label: '봉우리·시설', source: 'OSM Overpass' },
  { id: LayerId.PHOTOS, label: '현장 사진', source: 'Wikimedia Commons' },
  { id: LayerId.SKY, label: '하늘·안개', source: 'Atmosphere' },
];

export const LayerControlView = () => {
  const visibility = useLayerStore((state) => state.visibility);
  const exaggeration = useLayerStore((state) => state.exaggeration);
  const toggleLayer = useLayerStore((state) => state.toggleLayer);
  const setExaggeration = useLayerStore((state) => state.setExaggeration);

  const handleExaggerationChange = (event: ChangeEvent<HTMLInputElement>) => {
    setExaggeration(Number(event.target.value));
  };

  return (
    <div className="layer-control">
      <ul className="list">
        {LAYER_ROWS.map((row) => (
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
              <span className="layer-row__source">{row.source}</span>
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
