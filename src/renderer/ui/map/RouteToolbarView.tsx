import { PaidFeature } from '@shared/billing/PaidFeature';
import { PaidFeatureLockVariant } from '@renderer/model/PaidFeatureLockVariant';
import { startFlythrough } from '@renderer/service/FlythroughLauncher';
import { clearRoute, reverseRoute, setEditing, undoWaypoint, SNAP_RADIUS_METERS } from '@renderer/service/RouteService';
import { selectCanStartRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

/** 좌상단 경로 작성 툴바 (바깥 .map-toolbar 줄은 MapOverlaysView가 지명 검색창과 함께 감싼다) */
export const RouteToolbarView = () => {
  const isEditing = useRouteStore((state) => state.isEditing);
  const waypointCount = useRouteStore((state) => state.waypoints.length);
  const canFly = useRouteStore((state) => state.profile.length >= 2);
  // 등산로 그래프가 있으면 산을 고르지 않아도 켤 수 있다 — 켜면 산을 자동으로 고른다 (F26)
  const canStartRoute = useExploreStore(selectCanStartRoute);
  const { isAvailable: canUseFlythrough } = usePaidFeature(PaidFeature.FLYTHROUGH);

  const handleToggleEditing = () => {
    setEditing(!isEditing);
  };

  const handleFly = () => {
    startFlythrough();
  };

  return (
    <>
      <div className="map-toolbar__group" role="toolbar" aria-label="경로 작성">
        <button
          type="button"
          className={`btn btn--sm${isEditing ? ' btn--primary' : ''}`}
          aria-pressed={isEditing}
          disabled={!canStartRoute}
          onClick={handleToggleEditing}
          title={isEditing ? '경로 작성을 끝냅니다' : canStartRoute ? '지도를 클릭해 경유점을 추가합니다' : '산을 선택하거나 지도를 확대해 등산로를 먼저 불러오세요'}
        >
          <IconView name={IconName.PENCIL} size={12} />
          {isEditing ? '작성 끝내기' : '경로 작성'}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="마지막 경유점 취소"
          title="마지막 경유점 취소"
          disabled={waypointCount === 0}
          onClick={undoWaypoint}
        >
          <IconView name={IconName.UNDO} size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="경로 뒤집기"
          title="경로 뒤집기"
          disabled={waypointCount < 2}
          onClick={reverseRoute}
        >
          <IconView name={IconName.REVERSE} size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="경로 초기화"
          title="경로 초기화"
          disabled={waypointCount === 0}
          onClick={clearRoute}
        >
          <IconView name={IconName.TRASH} size={13} />
        </button>
      </div>
      <div className="map-toolbar__group">
        {canUseFlythrough ? (
          <button type="button" className="btn btn--sm btn--primary" disabled={!canFly} onClick={handleFly}>
            <IconView name={IconName.PLAY} size={10} />
            가상 등산
          </button>
        ) : (
          <PaidFeatureLockView feature={PaidFeature.FLYTHROUGH} variant={PaidFeatureLockVariant.INLINE} />
        )}
      </div>
      {isEditing ? (
        <div className="map-toolbar__hint map-toolbar__hint--editing" role="status">
          <strong>경로 작성 중</strong>
          <span>
            등산로를 클릭해 경유점 추가 · <span className="num">{SNAP_RADIUS_METERS} m</span> 이내 노드로 스냅
          </span>
        </div>
      ) : null}
    </>
  );
};
