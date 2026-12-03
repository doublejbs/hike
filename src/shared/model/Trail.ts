import type { GeoPoint } from './GeoPoint';
import type { SacScale } from './SacScale';
import type { TrailKind } from './TrailKind';

/** OSM way 하나에 대응하는 등산로 선형 */
export interface Trail {
  /** `way/<osm id>` */
  id: string;
  name?: string;
  kind: TrailKind;
  sacScale?: SacScale;
  /** 선형 좌표. `nodeIds`와 같은 길이·순서 */
  points: GeoPoint[];
  /** 각 좌표의 OSM node id (문자열). 길 사이 연결(교차점) 판정에 사용 */
  nodeIds: string[];
}
