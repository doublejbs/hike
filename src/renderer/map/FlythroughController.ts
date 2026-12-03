import type { Map as MaplibreMap } from 'maplibre-gl';
import { LngLat, Marker } from 'maplibre-gl';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { computeBearing } from '@shared/domain/geo/GeoMath';
import { FlythroughMode } from '@renderer/model/FlythroughMode';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { destinationPoint, normalizeBearing, shortestAngleDelta } from '@renderer/util/GeoExtra';
import { sampleProfileAt } from '@renderer/util/ProfileMath';

/** 1× 배속의 지면 이동 속도 (m/s). 10 km 경로가 16×에서 약 20초, 2×에서 약 3분 */
const BASE_GROUND_SPEED = 30;

/** 방위 계산용 전방 주시 거리 (m) */
const HEADING_LOOK_AHEAD = 100;
/** 방위를 새로 계산하기 위한 최소 전방 거리 (m). 경로 끝에서는 이전 방위를 유지한다 */
const MIN_HEADING_SAMPLE_METERS = 5;
/** 1인칭 시선 목표까지의 수평 거리 (m) */
const FIRST_PERSON_LOOK_DISTANCE = 250;
/**
 * 1인칭 카메라 높이 (지면 위 m, 과장 적용 후 공간 기준).
 * 너무 낮으면 근거리 위성영상이 뭉개져 보이므로 낮은 드론 높이로 둔다
 */
const FIRST_PERSON_EYE_HEIGHT = 32;
/** 시선 목표를 지면보다 이만큼 위에 두어 진행 방향 전방을 바라보게 한다 (m) */
const FIRST_PERSON_TARGET_HEIGHT = 8;
/** 발밑 지형 확인용 전방 거리 (m) — 오르막 직전에 카메라가 지형에 박히지 않게 한다 */
const FIRST_PERSON_NEAR_GROUND_METERS = 8;
const MIN_GROUND_CLEARANCE = 3;
/** 1인칭 피치 범위 (MapLibre pitch, 90 = 수평) */
const FIRST_PERSON_MAX_PITCH = 80;
const FIRST_PERSON_MIN_PITCH = 60;
/** 시선 목표가 카메라보다 최소 이만큼 낮아야 카메라 옵션을 계산할 수 있다 (m) */
const MIN_TARGET_DROP = 0.5;
const CHASE_BACK_DISTANCE = 250;
const CHASE_HEIGHT = 110;
const CHASE_MIN_CLEARANCE = 45;
/** 추적 모드 시선 목표의 지면 위 높이 (m) */
const CHASE_TARGET_HEIGHT = 2;
const ORBIT_RADIUS = 1100;
const ORBIT_HEIGHT = 520;
const ORBIT_MIN_CLEARANCE = 160;
/** 조감 모드 회전 속도 (°/s) */
const ORBIT_RATE = 5;
/** 반대 방향 (°) */
const HALF_TURN_DEGREES = 180;
/** 저역통과 시간 상수 (초) */
const HEADING_TAU = 0.7;
const GROUND_TAU = 0.3;
/** 시점 전환 보간 시간 (초) */
const MODE_BLEND_SECONDS = 1.1;
/** 이 거리 이상 한 번에 바뀌면(스크럽) 평활 상태를 초기화한다 */
const JUMP_RESET_METERS = 250;
const MAX_FRAME_SECONDS = 0.1;
const MS_PER_SECOND = 1000;
/** 이 값보다 변화가 작으면 평활이 수렴한 것으로 본다 */
const IDLE_HEADING_EPSILON = 0.02;
const IDLE_GROUND_EPSILON = 0.05;
/** 지형에 가려졌을 때 등산자 마커의 불투명도 */
const HIKER_COVERED_OPACITY = '0.35';
/** 정지·수렴 상태에서도 지형 타일 갱신에 대비해 주기적으로 카메라를 다시 맞춘다 (ms) */
const IDLE_REFRESH_MS = 500;

interface CameraPose {
  camera: GeoPoint;
  cameraAltitude: number;
  target: GeoPoint;
  targetAltitude: number;
}

const computeLowPassFactor = (dt: number, tau: number): number => (dt <= 0 ? 1 : 1 - Math.exp(-dt / tau));

const applyEaseInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

const interpolateLinear = (a: number, b: number, t: number): number => a + (b - a) * t;

/** MapLibre pitch에서 수평선 방향 (°) */
const HORIZON_PITCH = 90;

const toRadians = (degrees: number): number => (degrees * Math.PI) / HALF_TURN_DEGREES;

const blendPose = (from: CameraPose, to: CameraPose, t: number): CameraPose => ({
  camera: { lng: interpolateLinear(from.camera.lng, to.camera.lng, t), lat: interpolateLinear(from.camera.lat, to.camera.lat, t) },
  cameraAltitude: interpolateLinear(from.cameraAltitude, to.cameraAltitude, t),
  target: { lng: interpolateLinear(from.target.lng, to.target.lng, t), lat: interpolateLinear(from.target.lat, to.target.lat, t) },
  targetAltitude: interpolateLinear(from.targetAltitude, to.targetAltitude, t),
});

const createHikerElement = (): HTMLElement => {
  const element = document.createElement('div');

  element.className = 'hiker-marker';

  return element;
};

/**
 * 가상 등산 카메라. requestAnimationFrame으로 경로를 따라 카메라를 옮기고
 * 진행 거리를 FlythroughStore에 기록한다. 카메라는 항상 지형 위에 머무르도록 보정한다.
 */
export class FlythroughController {
  private readonly map: MaplibreMap;

  private readonly hikerMarker: Marker;

  private frameId: number | null = null;

  private lastTime: number | null = null;

  private lastDistance = Number.NaN;

  private heading: number | null = null;

  private smoothedGround: number | null = null;

  private orbitAngle = 0;

  private mode: FlythroughMode | null = null;

  private previousMode: FlythroughMode | null = null;

  private blendElapsed = MODE_BLEND_SECONDS;

  private isIdle = false;

  private lastAppliedAt = 0;

  private isHikerShown = false;

  constructor(map: MaplibreMap) {
    this.map = map;
    this.hikerMarker = new Marker({ element: createHikerElement(), opacityWhenCovered: HIKER_COVERED_OPACITY });
  }

  start = (): void => {
    if (this.frameId !== null) {
      return;
    }

    this.resetSmoothing();
    this.mode = null;
    this.map.stop();
    this.map.setCenterClampedToGround(false);
    this.setInteractions(false);
    this.frameId = requestAnimationFrame(this.tick);
  };

  stop = (): void => {
    if (this.frameId !== null) {
      cancelAnimationFrame(this.frameId);
    }

    this.frameId = null;
    this.lastTime = null;
    this.hideHiker();

    try {
      this.map.setCenterClampedToGround(true);
      this.setInteractions(true);
    } catch {
      // 지도가 먼저 제거된 경우(언마운트) 복원할 대상이 없다
    }
  };

  /** 마커는 한 번만 지도에 붙이고 이후에는 위치만 옮긴다 (addTo는 DOM과 리스너를 다시 만든다) */
  private showHiker = (point: GeoPoint): void => {
    this.hikerMarker.setLngLat([point.lng, point.lat]);

    if (!this.isHikerShown) {
      this.hikerMarker.addTo(this.map);
      this.isHikerShown = true;
    }
  };

  private hideHiker = (): void => {
    if (this.isHikerShown) {
      this.hikerMarker.remove();
      this.isHikerShown = false;
    }
  };

  private resetSmoothing = (): void => {
    this.heading = null;
    this.smoothedGround = null;
    this.isIdle = false;
  };

  private setInteractions = (isEnabled: boolean): void => {
    const handlers = [
      this.map.scrollZoom,
      this.map.boxZoom,
      this.map.dragRotate,
      this.map.dragPan,
      this.map.keyboard,
      this.map.doubleClickZoom,
      this.map.touchZoomRotate,
      this.map.touchPitch,
    ];

    handlers.forEach((handler) => {
      if (isEnabled) {
        handler.enable();
      } else {
        handler.disable();
      }
    });
  };

  /** 렌더링된 지형 높이 (과장 포함). 아직 타일이 없으면 프로파일 고도로 대신한다 */
  private groundAt = (point: GeoPoint, fallbackElevation: number): number => {
    const terrain = this.map.getTerrain();

    if (!terrain) {
      return 0;
    }

    const rendered = this.map.queryTerrainElevation([point.lng, point.lat]);

    return rendered ?? fallbackElevation * (terrain.exaggeration ?? 1);
  };

  private tick = (time: number): void => {
    this.frameId = requestAnimationFrame(this.tick);

    const dt = this.lastTime === null ? 0 : Math.min(MAX_FRAME_SECONDS, (time - this.lastTime) / MS_PER_SECOND);

    this.lastTime = time;

    const flythrough = useFlythroughStore.getState();
    const { profile } = useRouteStore.getState();
    const total = profile.at(-1)?.distance ?? 0;

    if (profile.length < 2 || total <= 0) {
      return;
    }

    let distance = Math.min(total, flythrough.distance);

    if (flythrough.isPlaying) {
      distance = Math.min(total, distance + BASE_GROUND_SPEED * flythrough.speed * dt);
      flythrough.setDistance(distance);

      if (distance >= total) {
        flythrough.setPlaying(false);
      }
    }

    if (Math.abs(distance - this.lastDistance) > JUMP_RESET_METERS) {
      this.resetSmoothing();
    }

    const hasMoved = distance !== this.lastDistance;

    this.lastDistance = distance;

    if (flythrough.mode !== this.mode) {
      this.previousMode = this.mode;
      this.mode = flythrough.mode;
      this.blendElapsed = 0;

      if (this.previousMode === null) {
        // 시작 직후에는 높은 조감 시점에서 내려오며 진입한다
        this.previousMode = FlythroughMode.ORBIT;
        this.orbitAngle = normalizeBearing(this.heading ?? 0);
      }

      this.isIdle = false;

      if (flythrough.mode === FlythroughMode.ORBIT) {
        this.orbitAngle = normalizeBearing((this.heading ?? 0) + HALF_TURN_DEGREES);
      }
    }

    // 정지 상태에서 평활이 수렴했다면 렌더링을 쉬게 한다 (조감 모드는 계속 회전)
    const isIdleFrame = this.isIdle && !hasMoved && flythrough.mode !== FlythroughMode.ORBIT;

    if (isIdleFrame && time - this.lastAppliedAt < IDLE_REFRESH_MS) {
      return;
    }

    this.lastAppliedAt = time;
    this.applyCamera(distance, total, dt, flythrough.mode);
  };

  private applyCamera = (distance: number, total: number, dt: number, mode: FlythroughMode): void => {
    const { profile, times } = useRouteStore.getState();
    const here = sampleProfileAt(profile, times, distance);
    const ahead = sampleProfileAt(profile, times, Math.min(total, distance + HEADING_LOOK_AHEAD));

    if (!here || !ahead) {
      return;
    }

    // 전방 주시점 방향으로 방위를 저역통과시켜 지그재그 길에서도 흔들리지 않게 한다
    const rawHeading =
      ahead.distance - here.distance > MIN_HEADING_SAMPLE_METERS ? computeBearing(here.point, ahead.point) : (this.heading ?? 0);
    const headingDelta = this.heading === null ? 0 : shortestAngleDelta(this.heading, rawHeading);

    this.heading =
      this.heading === null ? rawHeading : normalizeBearing(this.heading + headingDelta * computeLowPassFactor(dt, HEADING_TAU));

    const ground = this.groundAt(here.point, here.elevation);

    this.smoothedGround =
      this.smoothedGround === null ? ground : interpolateLinear(this.smoothedGround, ground, computeLowPassFactor(dt, GROUND_TAU));

    if (mode === FlythroughMode.ORBIT) {
      this.orbitAngle = normalizeBearing(this.orbitAngle + ORBIT_RATE * dt);
    }

    let pose = this.computePose(mode, here.point, distance, total);

    if (this.previousMode !== null && this.blendElapsed < MODE_BLEND_SECONDS) {
      this.blendElapsed += dt;
      pose = blendPose(
        this.computePose(this.previousMode, here.point, distance, total),
        pose,
        applyEaseInOut(Math.min(1, this.blendElapsed / MODE_BLEND_SECONDS)),
      );
    }

    // 어떤 경우에도 카메라가 지형 아래로 들어가지 않게 한다
    const cameraGround = this.groundAt(pose.camera, here.elevation);
    const cameraAltitude = Math.max(pose.cameraAltitude, cameraGround + MIN_GROUND_CLEARANCE);

    try {
      const options = this.map.calculateCameraOptionsFromTo(
        new LngLat(pose.camera.lng, pose.camera.lat),
        cameraAltitude,
        new LngLat(pose.target.lng, pose.target.lat),
        Math.min(pose.targetAltitude, cameraAltitude - MIN_TARGET_DROP),
      );

      this.map.jumpTo(options);
    } catch {
      // 카메라와 목표가 같은 점이면 계산할 수 없다 — 이번 프레임은 건너뛴다
    }

    if (mode === FlythroughMode.FIRST_PERSON && this.blendElapsed >= MODE_BLEND_SECONDS) {
      this.hideHiker();
    } else {
      this.showHiker(here.point);
    }

    this.isIdle =
      Math.abs(headingDelta) < IDLE_HEADING_EPSILON &&
      Math.abs(ground - (this.smoothedGround ?? ground)) < IDLE_GROUND_EPSILON &&
      this.blendElapsed >= MODE_BLEND_SECONDS;
  };

  private computePose = (mode: FlythroughMode, hiker: GeoPoint, distance: number, total: number): CameraPose => {
    const heading = this.heading ?? 0;
    const ground = this.smoothedGround ?? 0;
    const { profile, times } = useRouteStore.getState();

    if (mode === FlythroughMode.FIRST_PERSON) {
      const step = sampleProfileAt(profile, times, Math.min(total, distance + FIRST_PERSON_NEAR_GROUND_METERS));
      const nearGround = step ? this.groundAt(step.point, step.elevation) : ground;
      const cameraAltitude = Math.max(ground, nearGround) + FIRST_PERSON_EYE_HEIGHT;
      const target = destinationPoint(hiker, heading, FIRST_PERSON_LOOK_DISTANCE);
      const targetSample = sampleProfileAt(profile, times, Math.min(total, distance + FIRST_PERSON_LOOK_DISTANCE));
      const targetGround = this.groundAt(target, targetSample?.elevation ?? 0);
      // pitch를 [MIN, MAX] 범위로 묶기 위해 시선 목표 고도를 제한한다
      const highest = cameraAltitude - FIRST_PERSON_LOOK_DISTANCE * Math.tan(toRadians(HORIZON_PITCH - FIRST_PERSON_MAX_PITCH));
      const lowest = cameraAltitude - FIRST_PERSON_LOOK_DISTANCE * Math.tan(toRadians(HORIZON_PITCH - FIRST_PERSON_MIN_PITCH));
      const targetAltitude = Math.min(highest, Math.max(lowest, targetGround + FIRST_PERSON_TARGET_HEIGHT));

      return { camera: hiker, cameraAltitude, target, targetAltitude };
    }

    if (mode === FlythroughMode.CHASE) {
      const camera = destinationPoint(hiker, heading + HALF_TURN_DEGREES, CHASE_BACK_DISTANCE);
      const cameraGround = this.groundAt(camera, ground);

      return {
        camera,
        cameraAltitude: Math.max(ground + CHASE_HEIGHT, cameraGround + CHASE_MIN_CLEARANCE),
        target: hiker,
        targetAltitude: ground + CHASE_TARGET_HEIGHT,
      };
    }

    const camera = destinationPoint(hiker, this.orbitAngle, ORBIT_RADIUS);
    const cameraGround = this.groundAt(camera, ground);

    return {
      camera,
      cameraAltitude: Math.max(ground + ORBIT_HEIGHT, cameraGround + ORBIT_MIN_CLEARANCE),
      target: hiker,
      targetAltitude: ground,
    };
  };
}
