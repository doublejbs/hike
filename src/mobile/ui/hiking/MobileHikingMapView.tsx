import { useRef } from 'react';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { HikingMapViewState } from '@mobile/map/useMobileHikingMap';
import { useMobileHikingMap } from '@mobile/map/useMobileHikingMap';

interface Props {
  path: ElevatedPoint[];
  viewState: HikingMapViewState;
  hasFix: boolean;
  onUserPan: () => void;
  onFollowMe: () => void;
  onToggleHeadingUp: () => void;
}

/** 산행 지도 + 지도 버튼("내 위치" — 따라가기가 꺼졌을 때만, 북쪽 고정/진행 방향 회전) */
export const MobileHikingMapView = ({
  path,
  viewState,
  hasFix,
  onUserPan,
  onFollowMe,
  onToggleHeadingUp,
}: Props) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isFollowButtonVisible = hasFix && !viewState.isFollowing;

  useMobileHikingMap(containerRef, path, viewState, onUserPan);

  return (
    <div className="m-hiking-map">
      <div className="m-hiking-map__canvas" ref={containerRef} aria-label="산행 지도" role="region" />
      <div className="m-hiking-map__controls">
        <button
          type="button"
          className="m-map-button"
          onClick={onToggleHeadingUp}
          aria-pressed={viewState.isHeadingUp}
          aria-label={viewState.isHeadingUp ? '북쪽 고정으로 바꾸기' : '진행 방향으로 회전하기'}
        >
          {viewState.isHeadingUp ? '진행 방향' : '북쪽 고정'}
        </button>
        {isFollowButtonVisible && (
          <button type="button" className="m-map-button m-map-button--primary" onClick={onFollowMe}>
            내 위치
          </button>
        )}
      </div>
    </div>
  );
};
