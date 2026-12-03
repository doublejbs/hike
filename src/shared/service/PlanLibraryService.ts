import type { RoutePlan } from '../model/RoutePlan';
import type { ClockPort } from '../port/ClockPort';
import type { PlanRepository } from '../port/PlanRepository';
import { validateRoutePlan } from '../validation/InputValidator';

const PLAN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const SAVE_ERROR_MESSAGE = '계획을 저장하지 못했습니다.';
const REMOVE_ERROR_MESSAGE = '계획을 삭제하지 못했습니다.';

/** 저장소 키(파일명·IndexedDB 키)로 쓸 수 있는 id인지 검사한다 */
export const assertPlanId = (id: string): void => {
  if (!PLAN_ID_PATTERN.test(id)) {
    throw new Error('계획 ID 형식이 올바르지 않습니다.');
  }
};

/** 저장소에서 읽은 값을 저장 시와 같은 규칙(validateRoutePlan + id 형식)으로 검증한다. 손상된 레코드면 null */
export const readStoredPlan = (value: unknown): RoutePlan | null => {
  try {
    const plan = validateRoutePlan(value);

    assertPlanId(plan.id);

    return plan;
  } catch {
    return null;
  }
};

/** 검증을 통과한 계획만 updatedAt 내림차순으로 돌려준다 (손상 레코드는 건너뛴다). 입력은 바꾸지 않는다 */
export const selectValidPlans = (entries: readonly unknown[]): RoutePlan[] =>
  entries
    .map(readStoredPlan)
    .filter((plan): plan is RoutePlan => plan !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

interface PlanLibraryServiceOptions {
  repository: PlanRepository;
  clock: ClockPort;
}

/** 계획 목록·저장·삭제. 저장 형식은 PlanRepository 어댑터가 정한다 */
export class PlanLibraryService {
  private readonly repository: PlanRepository;

  private readonly clock: ClockPort;

  constructor({ repository, clock }: PlanLibraryServiceOptions) {
    this.repository = repository;
    this.clock = clock;
  }

  /** 검증을 통과한 계획만(알려진 필드만 복사) updatedAt 내림차순으로 돌려준다. 손상 레코드는 건너뛴다. 저장소를 읽지 못하면 빈 목록 */
  list = async (): Promise<RoutePlan[]> => {
    let entries: unknown[];

    try {
      entries = await this.repository.readAll();
    } catch {
      return [];
    }

    return selectValidPlans(entries);
  };

  /** plan은 validateRoutePlan으로 검증된 계획. updatedAt을 지금으로 바꿔 저장한다 */
  save = async (plan: RoutePlan): Promise<RoutePlan> => {
    assertPlanId(plan.id);

    const saved: RoutePlan = { ...plan, updatedAt: new Date(this.clock.now()).toISOString() };

    try {
      await this.repository.write(saved);
    } catch {
      throw new Error(SAVE_ERROR_MESSAGE);
    }

    return saved;
  };

  remove = async (id: string): Promise<void> => {
    assertPlanId(id);

    try {
      await this.repository.remove(id);
    } catch {
      throw new Error(REMOVE_ERROR_MESSAGE);
    }
  };
}
