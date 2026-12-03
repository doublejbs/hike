import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { flyToPoint } from '@renderer/map/CameraMoves';
import { removeWaypoint } from '@renderer/service/RouteService';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useUiStore } from '@renderer/state/UiStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatCoordinate, formatDistance } from '@renderer/util/Format';

interface Props {
  waypoints: SnappedWaypoint[];
  distances: number[];
}

export const WaypointListView = ({ waypoints, distances }: Props) => {
  const handleSelect = (index: number) => {
    const waypoint = waypoints[index];

    if (!waypoint) {
      return;
    }

    useSelectionStore.getState().select({ type: ObjectType.WAYPOINT, id: String(index) });
    useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
    flyToPoint(waypoint.point);
  };

  return (
    <ol className="waypoint-list">
      {waypoints.map((waypoint, index) => (
        <li key={`${waypoint.point.lng},${waypoint.point.lat},${index}`} className="waypoint-list__row">
          <button type="button" className="waypoint-list__main" onClick={() => handleSelect(index)}>
            <span
              className={`leg-badge${index === 0 ? ' leg-badge--start' : ''}${index === waypoints.length - 1 && index > 0 ? ' leg-badge--end' : ''}`}
            >
              {index + 1}
            </span>
            <span className="waypoint-list__coord num">{formatCoordinate(waypoint.point.lat, waypoint.point.lng)}</span>
            <span className="waypoint-list__distance num">{formatDistance(distances[index] ?? 0)}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`경유점 ${index + 1} 삭제`}
            title="경유점 삭제"
            onClick={() => removeWaypoint(index)}
          >
            <IconView name={IconName.CLOSE} size={10} />
          </button>
        </li>
      ))}
    </ol>
  );
};
