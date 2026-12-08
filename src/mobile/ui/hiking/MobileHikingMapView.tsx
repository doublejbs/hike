import { useRef } from 'react';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { HikingMapViewState } from '@mobile/map/useMobileHikingMap';
import { useMobileHikingMap } from '@mobile/map/useMobileHikingMap';
import { resolveHikingMapButtons } from '@mobile/util/HikingMapCamera';

interface Props {
  path: ElevatedPoint[];
  viewState: HikingMapViewState;
  /** 아래 정보 덩어리 높이 (px) — 지도 padding으로 뺀다 */
  bottomInset: number;
  hasFix: boolean;
  onUserPan: () => void;
  onFollowMe: () => void;
  onToggleHeadingUp: () => void;
}

/**
 * 지도 + 지도 버튼(아래 정보 덩어리 바로 위 오른쪽): "내 위치" — 따라가기가 꺼졌을 때만,
 * 북쪽 고정/진행 방향 회전 — 위치를 받은 뒤에만 (위치 전에는 효과가 없다)
 */
export const MobileHikingMapView = ({
  path,
  viewState,
  bottomInset,
  hasFix,
  onUserPan,
  onFollowMe,
  onToggleHeadingUp,
}: Props) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { isHeadingToggleVisible, isFollowButtonVisible } = resolveHikingMapButtons({
    hasFix,
    isFollowing: viewState.isFollowing,
  });

  useMobileHikingMap(containerRef, path, viewState, bottomInset, onUserPan);

  return (
    <div className="m-hiking-map">
      <div className="m-hiking-map__canvas" ref={containerRef} aria-label="계획 경로 지도" role="region" />
      <div className="m-hiking-map__controls">
        {isHeadingToggleVisible && (
          <button
            type="button"
            className="m-map-button"
            onClick={onToggleHeadingUp}
            aria-pressed={viewState.isHeadingUp}
            aria-label={viewState.isHeadingUp ? '북쪽 고정으로 바꾸기' : '진행 방향으로 회전하기'}
          >
            {viewState.isHeadingUp ? '진행 방향' : '북쪽 고정'}
          </button>
        )}
        {isFollowButtonVisible && (
          <button type="button" className="m-map-button m-map-button--primary" onClick={onFollowMe}>
            내 위치
          </button>
        )}
      </div>
    </div>
  );
};
