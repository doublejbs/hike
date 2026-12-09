import type { RoutePlan } from '@shared/model/RoutePlan';
import type { ClockPort } from '@shared/port/ClockPort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { assertPlanId, readStoredPlan, selectValidPlans } from '@shared/service/PlanLibraryService';
import type { CloudPlanRow } from './CloudPlanRepository';

/** 계정의 계획 목록 조회 결과 */
export interface CloudPlanList {
  /** 검증을 통과한 계획 (updatedAt 내림차순) */
  plans: RoutePlan[];
  /** 서버의 실제 행 수 (검증 전 — 깨진 행도 서버 개수 한도에 포함된다) */
  rawCount: number;
  /**
   * 검증을 통과하지 못한 행의 id ("손상된 계획" — 삭제·공유 끄기만 할 수 있다, F31).
   * 편집자가 공유 저장으로 계획 모양만 맞춘 data를 쓸 수 있으므로 주인에게 보여 정리할 수 있게 한다. id 형식이 틀린 행은 빠진다
   */
  corruptedIds: string[];
}

/** 계정 계획 저장소: 행 id까지 읽을 수 있는 PlanRepository (CloudPlanRepository) */
export interface CloudPlanSource extends PlanRepository {
  readRows: () => Promise<CloudPlanRow[]>;
}

/** 손상된 행의 id (형식이 맞는 id만, 중복 없이) */
const selectCorruptedIds = (rows: readonly CloudPlanRow[]): string[] => {
  const ids = new Set<string>();

  for (const row of rows) {
    if (row.id === null || readStoredPlan(row.data) !== null) {
      continue;
    }

    try {
      assertPlanId(row.id);
      ids.add(row.id);
    } catch {
      // 지울 수 없는 id — 목록에 보이지 않는다
    }
  }

  return [...ids];
};

interface CloudPlanLibraryOptions {
  repository: CloudPlanSource;
  clock: ClockPort;
}

/**
 * 계정(서버) 계획의 목록·저장·삭제. 검증·정렬 규칙은 PlanLibraryService와 같다.
 * PlanLibraryService(기기 저장소용)와 달리 읽기 실패를 빈 목록으로 바꾸지 않고, 저장소 오류(CloudRequestError)를
 * 호출마다 그대로 전달한다 — 동시에 도는 요청끼리 오류를 덮어쓰거나 가로채지 않는다.
 */
export class CloudPlanLibrary {
  private readonly repository: CloudPlanSource;

  private readonly clock: ClockPort;

  constructor({ repository, clock }: CloudPlanLibraryOptions) {
    this.repository = repository;
    this.clock = clock;
  }

  /** 읽지 못하면 reject (빈 목록과 구분한다) */
  list = async (): Promise<CloudPlanList> => {
    const rows = await this.repository.readRows();

    return {
      plans: selectValidPlans(rows.map((row) => row.data)),
      rawCount: rows.length,
      corruptedIds: selectCorruptedIds(rows),
    };
  };

  /** plan은 validateRoutePlan으로 검증된 계획. updatedAt을 지금으로 바꿔 저장한다 */
  save = async (plan: RoutePlan): Promise<RoutePlan> => {
    assertPlanId(plan.id);

    const saved: RoutePlan = { ...plan, updatedAt: new Date(this.clock.now()).toISOString() };

    await this.repository.write(saved);

    return saved;
  };

  /** 없는 id여도 성공 */
  remove = async (id: string): Promise<void> => {
    assertPlanId(id);
    await this.repository.remove(id);
  };

  /** 기기 계획 가져오기: updatedAt을 보존해 올린다 (다른 기기와 비교한 "더 최신" 판정 유지) */
  importPlan = async (plan: RoutePlan): Promise<void> => {
    assertPlanId(plan.id);
    await this.repository.write(plan);
  };
}
