import type { Building } from './Building';

/** 경로 주변 건물 조회 결과 */
export interface BuildingQueryResult {
  buildings: Building[];
  /** 원시 응답 원소 수가 상한에 닿아 일부가 빠졌을 수 있음 ("상한 도달" 표시용) */
  isTruncated: boolean;
}
