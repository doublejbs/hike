import type { Map as MaplibreMap } from 'maplibre-gl';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  map: MaplibreMap | null;
}

const PITCH_3D = 65;

/** 우상단 지도 컨트롤: 확대/축소 · 나침반(북쪽 정렬) · 2D/3D 전환 */
export const MapControlsView = ({ map }: Props) => {
  const bearing = useMapStatusStore((state) => state.camera.bearing);
  const pitch = useMapStatusStore((state) => state.camera.pitch);
  const is3d = pitch > 5;

  const handleZoomIn = () => {
    map?.zoomIn({ duration: 300 });
  };

  const handleZoomOut = () => {
    map?.zoomOut({ duration: 300 });
  };

  const handleResetNorth = () => {
    map?.easeTo({ bearing: 0, duration: 500 });
  };

  const handleTogglePitch = () => {
    map?.easeTo({ pitch: is3d ? 0 : PITCH_3D, duration: 600 });
  };

  return (
    <div className="map-controls" role="toolbar" aria-label="지도 컨트롤">
      <button type="button" className="map-controls__button" aria-label="확대" title="확대" onClick={handleZoomIn}>
        <IconView name={IconName.PLUS} size={13} />
      </button>
      <button type="button" className="map-controls__button" aria-label="축소" title="축소" onClick={handleZoomOut}>
        <IconView name={IconName.MINUS} size={13} />
      </button>
      <button
        type="button"
        className="map-controls__button"
        aria-label="북쪽으로 정렬"
        title="북쪽으로 정렬"
        onClick={handleResetNorth}
      >
        <IconView name={IconName.COMPASS} size={14} style={{ transform: `rotate(${-bearing}deg)` }} />
      </button>
      <button
        type="button"
        className={`map-controls__button${is3d ? ' map-controls__button--active' : ''}`}
        aria-label={is3d ? '2D 시점' : '3D 시점'}
        title={is3d ? '2D 시점' : '3D 시점'}
        onClick={handleTogglePitch}
      >
        <span className="map-controls__label num">{is3d ? '3D' : '2D'}</span>
      </button>
    </div>
  );
};
