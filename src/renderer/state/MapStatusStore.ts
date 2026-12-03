import { create } from 'zustand';
import { LoadState } from '@renderer/model/LoadState';

interface CursorReadout {
  lng: number;
  lat: number;
  /** 지형 고도 (m, 과장 제거). 지형이 없으면 null */
  elevation: number | null;
}

interface CameraReadout {
  zoom: number;
  pitch: number;
  bearing: number;
}

interface MapStatusState {
  isMapReady: boolean;
  cursor: CursorReadout | null;
  camera: CameraReadout;
  /** 고른 배경 지도의 소스(위성 타일 또는 벡터 타일) 적재 상태 */
  baseMapState: LoadState;
  demState: LoadState;
  /** 현재 축척에서 화면 1px당 m (중심 기준) */
  metersPerPixel: number;
  setMapReady: (isMapReady: boolean) => void;
  setCursor: (cursor: CursorReadout | null) => void;
  setCamera: (camera: CameraReadout, metersPerPixel: number) => void;
  setTileStates: (baseMapState: LoadState, demState: LoadState) => void;
}

export const useMapStatusStore = create<MapStatusState>()((set) => ({
  isMapReady: false,
  cursor: null,
  camera: { zoom: 0, pitch: 0, bearing: 0 },
  baseMapState: LoadState.IDLE,
  demState: LoadState.IDLE,
  metersPerPixel: 0,
  setMapReady: (isMapReady) => set({ isMapReady }),
  setCursor: (cursor) => set({ cursor }),
  setCamera: (camera, metersPerPixel) => set({ camera, metersPerPixel }),
  setTileStates: (baseMapState, demState) => set({ baseMapState, demState }),
}));
