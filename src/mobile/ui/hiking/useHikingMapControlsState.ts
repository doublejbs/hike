import { useCallback, useState } from 'react';

/**
 * 산행 지도 조작: 따라가기(처음 켜짐 — 지도를 손으로 끌면 꺼지고 "내 위치" 버튼으로 다시 켠다),
 * 북쪽 고정 / 진행 방향 회전 전환(처음 북쪽 고정).
 */
export const useHikingMapControlsState = () => {
  const [isFollowing, setIsFollowing] = useState(true);
  const [isHeadingUp, setIsHeadingUp] = useState(false);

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

  return { isFollowing, isHeadingUp, handleUserPan, handleFollowMe, handleToggleHeadingUp };
};
