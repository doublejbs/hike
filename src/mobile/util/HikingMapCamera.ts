import { HikingCameraMode } from '@mobile/model/HikingCameraMode';

/** 경로 맞춤 때 위·아래 가림 높이에 더하는 여백 (px) */
export const ROUTE_FIT_VERTICAL_MARGIN = 16;
/** 경로 맞춤 때 양옆 여백 (px) */
export const ROUTE_FIT_SIDE_PADDING = 24;
/** 처음 따라가기로 넘어갈 때 들어가는 줌 (등산로가 보이는 축척) */
export const HIKING_FOLLOW_ZOOM = 16;

export interface HikingCameraInput {
  /** 지도에 보일 내 위치가 있으면 true */
  hasFix: boolean;
  /** 따라가기 — 처음 켜짐, 사용자가 지도를 끌면 꺼진다 */
  isFollowing: boolean;
}

export interface RouteFitPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface RouteFitInsetInput {
  /** 상태 막대 + 상세 머리 높이 (px) */
  topInset: number;
  /** 하단 정보 덩어리 높이 (px) */
  bottomInset: number;
}

export interface HikingMapButtons {
  /** 북쪽 고정 / 진행 방향 전환 */
  isHeadingToggleVisible: boolean;
  /** 내 위치(따라가기 다시 켜기) */
  isFollowButtonVisible: boolean;
}

const toInset = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0);

/**
 * 지도 시점 (docs/MobileSpec.md 14.1): 사용자가 움직였으면 그대로, 위치가 있으면 따라가기,
 * 위치 전(권한 거부·기다리는 중)이면 경로 전체 맞춤
 */
export const resolveHikingCameraMode = ({ hasFix, isFollowing }: HikingCameraInput): HikingCameraMode => {
  if (!isFollowing) {
    return HikingCameraMode.FREE;
  }

  return hasFix ? HikingCameraMode.FOLLOW : HikingCameraMode.FIT_ROUTE;
};

/** 경로 맞춤 여백: 머리·정보 덩어리에 가리지 않는 영역 안에 경로 전체가 들어오게 한다 */
export const computeRouteFitPadding = ({ topInset, bottomInset }: RouteFitInsetInput): RouteFitPadding => ({
  top: toInset(topInset) + ROUTE_FIT_VERTICAL_MARGIN,
  bottom: toInset(bottomInset) + ROUTE_FIT_VERTICAL_MARGIN,
  left: ROUTE_FIT_SIDE_PADDING,
  right: ROUTE_FIT_SIDE_PADDING,
});

/** 경로를 다시 맞출지: 아직 맞춘 적이 없거나(null) 여백(머리·정보 덩어리 높이)이 바뀌었을 때만 */
export const shouldRefitRoute = (last: RouteFitPadding | null, next: RouteFitPadding): boolean =>
  last === null ||
  last.top !== next.top ||
  last.bottom !== next.bottom ||
  last.left !== next.left ||
  last.right !== next.right;

/**
 * 지도 버튼: 위치 전에는 진행 방향이 없어 전환 버튼이 효과가 없으므로 숨긴다.
 * "내 위치"는 위치가 있고 따라가기가 꺼졌을 때만
 */
export const resolveHikingMapButtons = ({ hasFix, isFollowing }: HikingCameraInput): HikingMapButtons => ({
  isHeadingToggleVisible: hasFix,
  isFollowButtonVisible: hasFix && !isFollowing,
});

export interface FollowZoomInput {
  /** 직전 동기화 때의 시점. 처음이면 null */
  previousMode: HikingCameraMode | null;
  mode: HikingCameraMode;
  /** 따라가기 줌을 아직 다 들어가지 못했으면 true (움직임이 다음 위치로 끊겼을 때 이어 간다) */
  isPending: boolean;
  /** 지금 지도 줌 */
  currentZoom: number;
}

/**
 * 따라가기 줌을 걸지 (docs/MobileSpec.md 12.6·14.1): 처음 따라가기로 넘어갈 때(첫 위치 — 경로 맞춤에서 또는 처음부터)
 * 따라가기 줌까지 들어간다. 다음 위치로 움직임이 끊겨도 그 줌에 닿을 때까지 이어 간다.
 * 이미 그만큼 가까우면 걸지 않고, 사용자가 움직였거나(FREE) "내 위치"로 다시 켤 때는 사용자의 줌을 그대로 둔다
 */
export const shouldApplyFollowZoom = ({
  previousMode,
  mode,
  isPending,
  currentZoom,
}: FollowZoomInput): boolean => {
  if (mode !== HikingCameraMode.FOLLOW || currentZoom >= HIKING_FOLLOW_ZOOM) {
    return false;
  }

  if (previousMode === null || previousMode === HikingCameraMode.FIT_ROUTE) {
    return true;
  }

  return previousMode === HikingCameraMode.FOLLOW && isPending;
};
