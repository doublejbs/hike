import type { GeoPoint } from './GeoPoint';
import type { PoiKind } from './PoiKind';

export interface Poi {
  /** `node/<osm id>` */
  id: string;
  kind: PoiKind;
  name?: string;
  point: GeoPoint;
  /** OSM ele 태그 (m). 없으면 undefined */
  elevation?: number;
}
