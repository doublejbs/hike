import type { ObjectType } from './ObjectType';

/** 인스펙터에서 선택한 객체 참조 */
export interface ObjectRef {
  type: ObjectType;
  /** 산: mountain.id, 경로: 'route', 경유점: 인덱스 문자열, 등산로·POI: OSM id, 사진: `commons/<pageid>` */
  id: string;
}
