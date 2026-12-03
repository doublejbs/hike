import type { RoutePlan } from '../model/RoutePlan';

/**
 * 계획 저장소 포트. 데스크탑은 userData/plans 파일, 웹은 IndexedDB(불가 시 메모리)가 구현한다.
 * 형식 검증·정렬·updatedAt 갱신은 PlanLibraryService가 맡는다.
 */
export interface PlanRepository {
  /** 저장된 모든 항목 (형식이 깨진 항목이 섞여 있을 수 있다) */
  readAll: () => Promise<unknown[]>;
  /** 같은 id면 덮어쓴다. 실패하면 reject */
  write: (plan: RoutePlan) => Promise<void>;
  /** 없는 id여도 성공으로 본다. 실패하면 reject */
  remove: (id: string) => Promise<void>;
}
