import { HikingCameraMode } from '@mobile/model/HikingCameraMode';
import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';

/** 3D 기울기 (°) */
export const TERRAIN_3D_PITCH = 60;
/** 3D에서 두 손가락으로 기울일 수 있는 최대 기울기 (°) — 지평선 쪽 타일을 너무 많이 받지 않게 데스크탑(85°)보다 낮춘다 */
export const TERRAIN_3D_MAX_PITCH = 70;
/** 지형 과장 (데스크탑 LayerStore 기본값과 같다) */
export const TERRAIN_3D_EXAGGERATION = 1.3;
/** 2D ↔ 3D 전환 때 기울이거나 펴는 시간 (ms) */
export const MAP_VIEW_MODE_TRANSITION_MS = 600;

/** 북쪽 고정 방위 (°) */
export const NORTH_UP_BEARING = 0;

const FLAT_PITCH = 0;
const VIEW_MODE_BUTTON_ARIA_LABEL = '3D 지형 보기';

/** 모드별 카메라 값 */
export interface MapViewModeCamera {
  /** 코드 이동이 맞추는 기울기 (°) */
  pitch: number;
  /** 최대 기울기 (°) — 2D는 0으로 고정 */
  maxPitch: number;
  /** 지형 과장. null이면 지형을 끈다 */
  terrainExaggeration: number | null;
  /** 두 손가락 기울이기·회전 허용 */
  isPitchRotateEnabled: boolean;
}

export interface CameraPitchInput {
  cameraMode: HikingCameraMode;
  viewMode: MobileMapViewMode;
}

export interface CameraBearingInput {
  cameraMode: HikingCameraMode;
  viewMode: MobileMapViewMode;
  /** 진행 방향 회전 (false면 북쪽 고정) */
  isHeadingUp: boolean;
  /** 진행 방향 (0–360°). 모르면 null */
  heading: number | null;
  /** 지도의 지금 방위 (°) — 진행 방향을 모를 때 그대로 둔다 */
  currentBearing: number;
}

export interface MapViewModeButton {
  /** 지금 상태 (`2D`/`3D`) */
  label: string;
  ariaLabel: string;
  /** 3D일 때 눌림(강조) */
  isPressed: boolean;
}

/** 모드별 카메라 값 (docs/MobileSpec.md 15.2): 2D는 평면 고정, 3D는 60° 기울기·지형 1.3·제스처 허용 */
export const resolveMapViewModeCamera = (mode: MobileMapViewMode): MapViewModeCamera => {
  if (mode === MobileMapViewMode.TERRAIN_3D) {
    return {
      pitch: TERRAIN_3D_PITCH,
      maxPitch: TERRAIN_3D_MAX_PITCH,
      terrainExaggeration: TERRAIN_3D_EXAGGERATION,
      isPitchRotateEnabled: true,
    };
  }

  return {
    pitch: FLAT_PITCH,
    maxPitch: FLAT_PITCH,
    terrainExaggeration: null,
    isPitchRotateEnabled: false,
  };
};

export const toggleMapViewMode = (mode: MobileMapViewMode): MobileMapViewMode =>
  mode === MobileMapViewMode.TERRAIN_3D ? MobileMapViewMode.FLAT_2D : MobileMapViewMode.TERRAIN_3D;

/**
 * 코드 이동(경로 맞춤·따라가기·진행 방향 회전)에 넘길 기울기: 경로 맞춤·따라가기는 지금 모드의 pitch,
 * 사용자가 움직였으면(FREE) 3D에서는 사용자가 기울인 값을 그대로 두고(null) 2D에서는 평면(0)
 */
export const resolveCameraPitch = ({ cameraMode, viewMode }: CameraPitchInput): number | null => {
  if (cameraMode === HikingCameraMode.FREE && viewMode === MobileMapViewMode.TERRAIN_3D) {
    return null;
  }

  const { pitch } = resolveMapViewModeCamera(viewMode);

  return pitch;
};

/**
 * 코드 이동(따라가기·진행 방향 회전)에 넘길 방위: 진행 방향 회전이면 진행 방향(모르면 지금 방위),
 * 북쪽 고정이면 0. 단, 사용자가 움직인(FREE) 3D 북쪽 고정에서는 사용자가 두 손가락으로 돌린 방위를 그대로 둔다(null)
 */
export const resolveCameraBearing = ({
  cameraMode,
  viewMode,
  isHeadingUp,
  heading,
  currentBearing,
}: CameraBearingInput): number | null => {
  if (isHeadingUp) {
    return heading ?? currentBearing;
  }

  if (cameraMode === HikingCameraMode.FREE && viewMode === MobileMapViewMode.TERRAIN_3D) {
    return null;
  }

  return NORTH_UP_BEARING;
};

/** 2D/3D 전환 버튼: 지금 상태를 글자로, 3D일 때 눌림 */
export const describeMapViewModeButton = (mode: MobileMapViewMode): MapViewModeButton => {
  const isTerrain = mode === MobileMapViewMode.TERRAIN_3D;

  return {
    label: isTerrain ? '3D' : '2D',
    ariaLabel: VIEW_MODE_BUTTON_ARIA_LABEL,
    isPressed: isTerrain,
  };
};
