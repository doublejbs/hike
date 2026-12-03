import type { RoutePlan } from '@shared/model/RoutePlan';
import type { ClockPort } from '@shared/port/ClockPort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { assertPlanId, selectValidPlans } from '@shared/service/PlanLibraryService';

/** 계정의 계획 목록 조회 결과 */
export interface CloudPlanList {
  /** 검증을 통과한 계획 (updatedAt 내림차순) */
  plans: RoutePlan[];
  /** 서버의 실제 행 수 (검증 전 — 깨진 행도 서버 개수 한도에 포함된다) */
  rawCount: number;
}

interface CloudPlanLibraryOptions {
  repository: PlanRepository;
  clock: ClockPort;
}

/**
 * 계정(서버) 계획의 목록·저장·삭제. 검증·정렬 규칙은 PlanLibraryService와 같다.
 * PlanLibraryService(기기 저장소용)와 달리 읽기 실패를 빈 목록으로 바꾸지 않고, 저장소 오류(CloudRequestError)를
 * 호출마다 그대로 전달한다 — 동시에 도는 요청끼리 오류를 덮어쓰거나 가로채지 않는다.
 */
export class CloudPlanLibrary {
  private readonly repository: PlanRepository;

  private readonly clock: ClockPort;

  constructor({ repository, clock }: CloudPlanLibraryOptions) {
    this.repository = repository;
    this.clock = clock;
  }

  /** 읽지 못하면 reject (빈 목록과 구분한다) */
  list = async (): Promise<CloudPlanList> => {
    const entries = await this.repository.readAll();

    return { plans: selectValidPlans(entries), rawCount: entries.length };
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
