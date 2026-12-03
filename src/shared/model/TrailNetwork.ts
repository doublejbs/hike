import type { BoundingBox } from './BoundingBox';
import type { Poi } from './Poi';
import type { Trail } from './Trail';

export interface TrailNetwork {
  bounds: BoundingBox;
  trails: Trail[];
  pois: Poi[];
  /** ISO 8601 */
  fetchedAt: string;
}
