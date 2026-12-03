import type { Subscription } from '@shared/billing/Subscription';
import { parseSubscriptionRow } from '@shared/billing/Subscription';
import type { CloudGateway, CloudRow } from './CloudGateway';
import { toCloudRequestError } from './CloudRequestError';
import { CloudTable } from './CloudTable';

/** 클라이언트가 읽는 subscriptions 열 (빌링키·customerKey 등 서버 전용 값은 이 테이블에 없다) */
const SUBSCRIPTION_COLUMNS = [
  'plan_interval',
  'status',
  'current_period_start',
  'current_period_end',
  'next_charge_at',
  'card_issuer_code',
  'card_number_masked',
];

/**
 * subscriptions 테이블의 본인 행 읽기 (RLS). 쓰기는 Edge Function만 한다.
 * 행이 없거나 형식이 깨졌으면 null(무료). 읽기 실패는 분류된 CloudRequestError로 reject 한다.
 */
export class SubscriptionRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  load = async (): Promise<Subscription | null> => {
    let rows: CloudRow[];

    try {
      rows = await this.gateway.selectRows(CloudTable.SUBSCRIPTIONS, SUBSCRIPTION_COLUMNS);
    } catch (error) {
      throw toCloudRequestError(error);
    }

    const row = rows[0];

    return row === undefined ? null : parseSubscriptionRow(row);
  };
}
