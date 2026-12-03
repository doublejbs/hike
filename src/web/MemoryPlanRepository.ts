import type { RoutePlan } from '@shared/model/RoutePlan';
import type { PlanRepository } from '@shared/port/PlanRepository';

/** IndexedDB를 쓸 수 없을 때의 PlanRepository (탭을 닫으면 사라진다) */
export class MemoryPlanRepository implements PlanRepository {
  private readonly plans = new Map<string, RoutePlan>();

  readAll = async (): Promise<unknown[]> => [...this.plans.values()].map((plan) => structuredClone(plan));

  write = async (plan: RoutePlan): Promise<void> => {
    this.plans.set(plan.id, structuredClone(plan));
  };

  remove = async (id: string): Promise<void> => {
    this.plans.delete(id);
  };
}
