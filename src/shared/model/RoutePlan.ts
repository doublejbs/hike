import type { ElevatedPoint, GeoPoint } from './GeoPoint';
import type { Mountain } from './Mountain';
import type { TimetableSettings } from './TimetableSettings';

/** 저장 가능한 등산 계획 */
export interface RoutePlan {
  id: string;
  name: string;
  mountain: Mountain;
  /** 사용자가 찍은(스냅된) 경유점 */
  waypoints: GeoPoint[];
  /** 경유점을 등산로로 이은 전체 경로 (고도 포함) */
  path: ElevatedPoint[];
  /** 출발 일시 ISO 8601 */
  departure: string;
  memo: string;
  createdAt: string;
  updatedAt: string;
  /**
   * 산행 시간표 설정 (F27, 선택 필드). 옛 계획에는 없고, 없으면 기본값으로 읽는다.
   * 옛 버전 검증기는 알려진 필드만 복사하므로 이 필드가 있어도 계획을 거부하지 않는다
   */
  timetable?: TimetableSettings;
}
