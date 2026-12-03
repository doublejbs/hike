import { LoadState } from '@renderer/model/LoadState';
import { BASE_MAP_ATTRIBUTION } from '@renderer/map/BaseMapLayers';
import { DEM_ATTRIBUTION, SATELLITE_ATTRIBUTION } from '@renderer/map/MapStyle';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { formatElevation, formatLatitude, formatLongitude } from '@renderer/util/Format';

interface SourceDotProps {
  label: string;
  state: LoadState;
}

const STATE_LABEL: Record<LoadState, string> = {
  [LoadState.IDLE]: '대기',
  [LoadState.LOADING]: '로딩 중',
  [LoadState.READY]: '정상',
  [LoadState.ERROR]: '오류',
};

const SourceDotView = ({ label, state }: SourceDotProps) => (
  <span className="status-source" title={`${label}: ${STATE_LABEL[state]}`}>
    <span className={`status-dot status-dot--${state}`} />
    {label}
  </span>
);

const normalizeBearing = (bearing: number): number => ((Math.round(bearing) % 360) + 360) % 360;

export const StatusBarView = () => {
  const cursor = useMapStatusStore((state) => state.cursor);
  const camera = useMapStatusStore((state) => state.camera);
  const baseMapState = useMapStatusStore((state) => state.baseMapState);
  const demState = useMapStatusStore((state) => state.demState);
  const networkState = useExploreStore((state) => state.networkState);
  const weatherState = useExploreStore((state) => state.weatherState);
  const photosState = usePhotoStore((state) => state.photosState);

  return (
    <footer className="statusbar">
      <div className="statusbar__group statusbar__cursor num">
        {cursor ? (
          <>
            <span>{formatLatitude(cursor.lat)}</span>
            <span>{formatLongitude(cursor.lng)}</span>
            <span className="statusbar__key">ELEV</span>
            <span>{cursor.elevation === null ? '—' : formatElevation(cursor.elevation)}</span>
          </>
        ) : (
          <span className="faint">커서를 지도 위에 올리면 좌표·고도를 표시합니다</span>
        )}
      </div>
      <div className="statusbar__group num">
        <span className="statusbar__key">Z</span>
        <span>{camera.zoom.toFixed(2)}</span>
        <span className="statusbar__key">P</span>
        <span>{Math.round(camera.pitch)}°</span>
        <span className="statusbar__key">B</span>
        <span>{String(normalizeBearing(camera.bearing)).padStart(3, '0')}°</span>
      </div>
      <div className="statusbar__group statusbar__sources">
        <SourceDotView label="배경" state={baseMapState} />
        <SourceDotView label="DEM" state={demState} />
        <SourceDotView label="OSM" state={networkState} />
        <SourceDotView label="기상" state={weatherState} />
        <SourceDotView label="사진" state={photosState} />
      </div>
      <div className="statusbar__attribution" title="데이터 출처">
        © {SATELLITE_ATTRIBUTION} · {DEM_ATTRIBUTION} · {BASE_MAP_ATTRIBUTION} · © OpenStreetMap contributors
        · Open-Meteo · Wikimedia Commons
      </div>
    </footer>
  );
};
