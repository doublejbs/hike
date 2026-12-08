import { useCallback, useEffect, useState } from 'react';
import { getDeviceStorage } from '@mobile/util/DeviceStorage';
import { describeMapViewModeButton, toggleMapViewMode } from '@mobile/util/MapViewModeCamera';
import { loadMapViewMode, saveMapViewMode } from '@mobile/util/MapViewModeStorage';

/**
 * 산행 지도 조작: 따라가기(처음 켜짐 — 지도를 손으로 끌면 꺼지고 "내 위치" 버튼으로 다시 켠다),
 * 북쪽 고정 / 진행 방향 회전 전환(처음 북쪽 고정), 2D/3D 지형 전환(기기에 저장 — docs/MobileSpec.md 15.1).
 */
export const useHikingMapControlsState = () => {
  const [isFollowing, setIsFollowing] = useState(true);
  const [isHeadingUp, setIsHeadingUp] = useState(false);
  const [viewMode, setViewMode] = useState(() => loadMapViewMode(getDeviceStorage()));
  const viewModeButton = describeMapViewModeButton(viewMode);

  // 바뀐 보기 방식을 기기에 저장한다 (처음 불러온 값을 다시 저장하는 것은 해가 없다)
  useEffect(() => {
    saveMapViewMode(getDeviceStorage(), viewMode);
  }, [viewMode]);

  // 지도 리스너가 ref로 들고 있으므로 같은 함수를 유지한다
  const handleUserPan = useCallback(() => {
    setIsFollowing(false);
  }, []);

  const handleFollowMe = () => {
    setIsFollowing(true);
  };

  const handleToggleHeadingUp = () => {
    setIsHeadingUp((value) => !value);
  };

  const handleToggleViewMode = () => {
    setViewMode((prev) => toggleMapViewMode(prev));
  };

  return {
    isFollowing,
    isHeadingUp,
    viewMode,
    viewModeButton,
    handleUserPan,
    handleFollowMe,
    handleToggleHeadingUp,
    handleToggleViewMode,
  };
};
