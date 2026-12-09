import type { RoutePlan } from '@shared/model/RoutePlan';
import type { PlanRepository } from '@shared/port/PlanRepository';
import type { CloudGateway } from './CloudGateway';
import { toCloudRequestError } from './CloudRequestError';
import { CloudTable } from './CloudTable';

const PLAN_CONFLICT_COLUMNS = ['user_id', 'id'];
const PLAN_SELECT_COLUMNS = ['id', 'data'];

/** plans 행 하나 (id는 서버 열 — data가 깨졌어도 지우거나 공유를 끌 수 있게 따로 읽는다) */
export interface CloudPlanRow {
  /** 행 id. 문자열이 아니면 null */
  id: string | null;
  /** 계획 data 원시 값 (형식이 깨졌을 수 있다) */
  data: unknown;
}

/** updated_at에 넣을 시각: 계획의 updatedAt(해석 가능할 때) 또는 지금 */
const toUpdatedAt = (plan: RoutePlan): string =>
  Number.isNaN(Date.parse(plan.updatedAt)) ? new Date().toISOString() : plan.updatedAt;

/** 게이트웨이 실패를 분류된 CloudRequestError로 바꿔 그대로 reject 한다 (호출마다 독립 — 공유 오류 상태 없음) */
const runRequest = async <T>(operation: Promise<T>): Promise<T> => {
  try {
    return await operation;
  } catch (error) {
    throw toCloudRequestError(error);
  }
};

/**
 * plans 테이블의 PlanRepository 구현. 검증·정렬·updatedAt 갱신은 CloudPlanLibrary가 맡는다.
 * 실패는 호출한 쪽으로 분류(한도 초과·만료 등)와 함께 전달한다.
 */
export class CloudPlanRepository implements PlanRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  /** updated_at 내림차순 행 (id와 data 원시 값) */
  readRows = async (): Promise<CloudPlanRow[]> => {
    const rows = await runRequest(
      this.gateway.selectRows(CloudTable.PLANS, PLAN_SELECT_COLUMNS, {
        column: 'updated_at',
        ascending: false,
      }),
    );

    return rows.map((row) => ({ id: typeof row.id === 'string' ? row.id : null, data: row.data }));
  };

  readAll = async (): Promise<unknown[]> => (await this.readRows()).map((row) => row.data);

  write = async (plan: RoutePlan): Promise<void> => {
    await runRequest(
      this.gateway.upsertRows(
        CloudTable.PLANS,
        [{ id: plan.id, data: plan, updated_at: toUpdatedAt(plan) }],
        PLAN_CONFLICT_COLUMNS,
      ),
    );
  };

  remove = async (id: string): Promise<void> => {
    await runRequest(this.gateway.deleteRows(CloudTable.PLANS, 'id', [id]));
  };
}
