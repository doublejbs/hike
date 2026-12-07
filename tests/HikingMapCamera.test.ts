import { describe, expect, it } from 'vitest';
import { HikingCameraMode } from '@mobile/model/HikingCameraMode';
import {
  HIKING_FOLLOW_ZOOM,
  ROUTE_FIT_SIDE_PADDING,
  ROUTE_FIT_VERTICAL_MARGIN,
  computeRouteFitPadding,
  resolveHikingCameraMode,
  resolveHikingMapButtons,
  shouldApplyFollowZoom,
  shouldRefitRoute,
} from '@mobile/util/HikingMapCamera';

describe('resolveHikingCameraMode (계획 상세 지도 시점, docs/MobileSpec.md 14.1)', () => {
  it('위치 전(권한 거부·기다리는 중)이면 경로 전체 맞춤', () => {
    expect(resolveHikingCameraMode({ hasFix: false, isFollowing: true })).toBe(HikingCameraMode.FIT_ROUTE);
  });

  it('위치를 받으면 따라가기', () => {
    expect(resolveHikingCameraMode({ hasFix: true, isFollowing: true })).toBe(HikingCameraMode.FOLLOW);
  });

  it('사용자가 지도를 움직였으면(따라가기 꺼짐) 위치가 있든 없든 그대로 둔다', () => {
    expect(resolveHikingCameraMode({ hasFix: false, isFollowing: false })).toBe(HikingCameraMode.FREE);
    expect(resolveHikingCameraMode({ hasFix: true, isFollowing: false })).toBe(HikingCameraMode.FREE);
  });
});

describe('computeRouteFitPadding (경로 맞춤 여백)', () => {
  it('위는 상태 막대·머리 높이, 아래는 정보 덩어리 높이에 여백을 더하고 양옆은 고정 여백', () => {
    expect(computeRouteFitPadding({ topInset: 100, bottomInset: 320 })).toEqual({
      top: 100 + ROUTE_FIT_VERTICAL_MARGIN,
      bottom: 320 + ROUTE_FIT_VERTICAL_MARGIN,
      left: ROUTE_FIT_SIDE_PADDING,
      right: ROUTE_FIT_SIDE_PADDING,
    });
  });

  it('잴 수 없는 값(음수·숫자 아님)은 0으로 본다', () => {
    expect(computeRouteFitPadding({ topInset: Number.NaN, bottomInset: -5 })).toEqual({
      top: ROUTE_FIT_VERTICAL_MARGIN,
      bottom: ROUTE_FIT_VERTICAL_MARGIN,
      left: ROUTE_FIT_SIDE_PADDING,
      right: ROUTE_FIT_SIDE_PADDING,
    });
  });
});

describe('resolveHikingMapButtons (지도 버튼)', () => {
  it('위치 전에는 북쪽 고정/진행 방향 전환·내 위치 버튼을 모두 숨긴다 (효과가 없다)', () => {
    expect(resolveHikingMapButtons({ hasFix: false, isFollowing: true })).toEqual({
      isHeadingToggleVisible: false,
      isFollowButtonVisible: false,
    });
    expect(resolveHikingMapButtons({ hasFix: false, isFollowing: false })).toEqual({
      isHeadingToggleVisible: false,
      isFollowButtonVisible: false,
    });
  });

  it('위치가 있으면 전환 버튼, 따라가기가 꺼졌을 때만 내 위치 버튼', () => {
    expect(resolveHikingMapButtons({ hasFix: true, isFollowing: true })).toEqual({
      isHeadingToggleVisible: true,
      isFollowButtonVisible: false,
    });
    expect(resolveHikingMapButtons({ hasFix: true, isFollowing: false })).toEqual({
      isHeadingToggleVisible: true,
      isFollowButtonVisible: true,
    });
  });
});

describe('shouldRefitRoute (경로 다시 맞추기)', () => {
  const PADDING = computeRouteFitPadding({ topInset: 100, bottomInset: 320 });

  it('아직 맞춘 적이 없으면 맞춘다', () => {
    expect(shouldRefitRoute(null, PADDING)).toBe(true);
  });

  it('여백이 같으면 다시 맞추지 않는다', () => {
    expect(shouldRefitRoute(PADDING, { ...PADDING })).toBe(false);
  });

  it('정보 덩어리 높이가 바뀌면 다시 맞춘다', () => {
    expect(shouldRefitRoute(PADDING, computeRouteFitPadding({ topInset: 100, bottomInset: 280 }))).toBe(true);
  });
});

describe('shouldApplyFollowZoom (처음 따라가기 줌)', () => {
  const ROUTE_ZOOM = 12;

  it('경로 맞춤에서 첫 위치로 따라가기가 되면 따라가기 줌으로 들어간다', () => {
    expect(
      shouldApplyFollowZoom({
        previousMode: HikingCameraMode.FIT_ROUTE,
        mode: HikingCameraMode.FOLLOW,
        isPending: false,
        currentZoom: ROUTE_ZOOM,
      }),
    ).toBe(true);
  });

  it('처음부터 위치가 있어도 들어간다', () => {
    expect(
      shouldApplyFollowZoom({
        previousMode: null,
        mode: HikingCameraMode.FOLLOW,
        isPending: false,
        currentZoom: ROUTE_ZOOM,
      }),
    ).toBe(true);
  });

  it('들어가는 중 다음 위치로 움직임이 끊기면 줌에 닿을 때까지 이어 간다', () => {
    const input = { previousMode: HikingCameraMode.FOLLOW, mode: HikingCameraMode.FOLLOW, currentZoom: 14 };

    expect(shouldApplyFollowZoom({ ...input, isPending: true })).toBe(true);
    expect(shouldApplyFollowZoom({ ...input, isPending: true, currentZoom: HIKING_FOLLOW_ZOOM })).toBe(false);
  });

  it('그 뒤의 따라가기는 사용자의 줌을 그대로 둔다', () => {
    expect(
      shouldApplyFollowZoom({
        previousMode: HikingCameraMode.FOLLOW,
        mode: HikingCameraMode.FOLLOW,
        isPending: false,
        currentZoom: ROUTE_ZOOM,
      }),
    ).toBe(false);
  });

  it('"내 위치"로 다시 켜거나(FREE → FOLLOW) 따라가기가 아니면 걸지 않는다', () => {
    expect(
      shouldApplyFollowZoom({
        previousMode: HikingCameraMode.FREE,
        mode: HikingCameraMode.FOLLOW,
        isPending: true,
        currentZoom: ROUTE_ZOOM,
      }),
    ).toBe(false);
    expect(
      shouldApplyFollowZoom({
        previousMode: HikingCameraMode.FIT_ROUTE,
        mode: HikingCameraMode.FREE,
        isPending: true,
        currentZoom: ROUTE_ZOOM,
      }),
    ).toBe(false);
  });

  it('이미 따라가기 줌만큼 가까우면 걸지 않는다', () => {
    expect(
      shouldApplyFollowZoom({
        previousMode: HikingCameraMode.FIT_ROUTE,
        mode: HikingCameraMode.FOLLOW,
        isPending: false,
        currentZoom: 17,
      }),
    ).toBe(false);
  });
});
