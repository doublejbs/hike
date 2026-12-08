import { describe, expect, it } from 'vitest';
import { HikingCameraMode } from '@mobile/model/HikingCameraMode';
import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';
import {
  TERRAIN_3D_EXAGGERATION,
  TERRAIN_3D_MAX_PITCH,
  TERRAIN_3D_PITCH,
  NORTH_UP_BEARING,
  describeMapViewModeButton,
  resolveCameraBearing,
  resolveCameraPitch,
  resolveMapViewModeCamera,
  toggleMapViewMode,
} from '@mobile/util/MapViewModeCamera';

describe('resolveMapViewModeCamera (모드별 카메라 값, docs/MobileSpec.md 15.2)', () => {
  it('2D: pitch 0·maxPitch 0·지형 없음·기울이기/회전 막음', () => {
    expect(resolveMapViewModeCamera(MobileMapViewMode.FLAT_2D)).toEqual({
      pitch: 0,
      maxPitch: 0,
      terrainExaggeration: null,
      isPitchRotateEnabled: false,
    });
  });

  it('3D: pitch 60·지형 과장 1.3(데스크탑 기본값)·기울이기/회전 허용', () => {
    const camera = resolveMapViewModeCamera(MobileMapViewMode.TERRAIN_3D);

    expect(camera).toEqual({
      pitch: TERRAIN_3D_PITCH,
      maxPitch: TERRAIN_3D_MAX_PITCH,
      terrainExaggeration: TERRAIN_3D_EXAGGERATION,
      isPitchRotateEnabled: true,
    });
    expect(TERRAIN_3D_PITCH).toBe(60);
    expect(TERRAIN_3D_EXAGGERATION).toBe(1.3);
  });

  it('3D 최대 기울기는 70°로 기본 기울기 이상이다', () => {
    expect(TERRAIN_3D_MAX_PITCH).toBe(70);
    expect(TERRAIN_3D_MAX_PITCH).toBeGreaterThanOrEqual(TERRAIN_3D_PITCH);
  });
});

describe('toggleMapViewMode', () => {
  it('2D ↔ 3D', () => {
    expect(toggleMapViewMode(MobileMapViewMode.FLAT_2D)).toBe(MobileMapViewMode.TERRAIN_3D);
    expect(toggleMapViewMode(MobileMapViewMode.TERRAIN_3D)).toBe(MobileMapViewMode.FLAT_2D);
  });
});

describe('resolveCameraPitch (코드 이동에 넘기는 기울기)', () => {
  it('경로 맞춤·따라가기는 지금 모드의 pitch를 넘긴다', () => {
    for (const cameraMode of [HikingCameraMode.FIT_ROUTE, HikingCameraMode.FOLLOW]) {
      expect(resolveCameraPitch({ cameraMode, viewMode: MobileMapViewMode.FLAT_2D })).toBe(0);
      expect(resolveCameraPitch({ cameraMode, viewMode: MobileMapViewMode.TERRAIN_3D })).toBe(
        TERRAIN_3D_PITCH,
      );
    }
  });

  it('사용자가 움직였으면(FREE) 3D에서는 사용자의 기울기를 그대로 두고(null), 2D에서는 0', () => {
    expect(
      resolveCameraPitch({ cameraMode: HikingCameraMode.FREE, viewMode: MobileMapViewMode.TERRAIN_3D }),
    ).toBeNull();
    expect(
      resolveCameraPitch({ cameraMode: HikingCameraMode.FREE, viewMode: MobileMapViewMode.FLAT_2D }),
    ).toBe(0);
  });
});

describe('resolveCameraBearing (코드 이동에 넘기는 방위)', () => {
  const ALL_CAMERA_MODES = [HikingCameraMode.FIT_ROUTE, HikingCameraMode.FOLLOW, HikingCameraMode.FREE];
  const ALL_VIEW_MODES = [MobileMapViewMode.FLAT_2D, MobileMapViewMode.TERRAIN_3D];

  it('진행 방향 회전이면 언제나 진행 방향으로 돌린다', () => {
    for (const cameraMode of ALL_CAMERA_MODES) {
      for (const viewMode of ALL_VIEW_MODES) {
        expect(
          resolveCameraBearing({ cameraMode, viewMode, isHeadingUp: true, heading: 120, currentBearing: 30 }),
        ).toBe(120);
      }
    }
  });

  it('진행 방향 회전인데 방향을 모르면 지금 방위를 그대로 둔다', () => {
    expect(
      resolveCameraBearing({
        cameraMode: HikingCameraMode.FOLLOW,
        viewMode: MobileMapViewMode.TERRAIN_3D,
        isHeadingUp: true,
        heading: null,
        currentBearing: 45,
      }),
    ).toBe(45);
  });

  it('사용자가 움직인(FREE) 3D 북쪽 고정은 사용자가 돌린 방위를 그대로 둔다(null)', () => {
    expect(
      resolveCameraBearing({
        cameraMode: HikingCameraMode.FREE,
        viewMode: MobileMapViewMode.TERRAIN_3D,
        isHeadingUp: false,
        heading: 120,
        currentBearing: 45,
      }),
    ).toBeNull();
  });

  it('그 밖의 북쪽 고정은 0 (2D는 FREE여도 0, 3D 따라가기·경로 맞춤도 0)', () => {
    expect(NORTH_UP_BEARING).toBe(0);
    expect(
      resolveCameraBearing({
        cameraMode: HikingCameraMode.FREE,
        viewMode: MobileMapViewMode.FLAT_2D,
        isHeadingUp: false,
        heading: 120,
        currentBearing: 45,
      }),
    ).toBe(NORTH_UP_BEARING);

    for (const cameraMode of [HikingCameraMode.FIT_ROUTE, HikingCameraMode.FOLLOW]) {
      expect(
        resolveCameraBearing({
          cameraMode,
          viewMode: MobileMapViewMode.TERRAIN_3D,
          isHeadingUp: false,
          heading: 120,
          currentBearing: 45,
        }),
      ).toBe(NORTH_UP_BEARING);
    }
  });
});

describe('describeMapViewModeButton (2D/3D 전환 버튼)', () => {
  it('지금 상태를 글자로 보여 주고 3D일 때 눌림(강조)', () => {
    expect(describeMapViewModeButton(MobileMapViewMode.FLAT_2D)).toEqual({
      label: '2D',
      ariaLabel: '3D 지형 보기',
      isPressed: false,
    });
    expect(describeMapViewModeButton(MobileMapViewMode.TERRAIN_3D)).toEqual({
      label: '3D',
      ariaLabel: '3D 지형 보기',
      isPressed: true,
    });
  });
});
