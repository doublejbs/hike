import type { PlanInterval } from '@shared/billing/PlanInterval';

/** billing-confirm 요청 (결제창에서 돌아온 값). 로그·스토어에 남기지 않는다 */
interface BillingConfirmRequest {
  /** 결제창에서 받은 포트원 빌링키 */
  billingKey: string;
  customerKey: string;
  interval: PlanInterval;
}

/**
 * 결제 Edge Function 호출 포트. 사용자 JWT는 구현(supabase-js)이 붙인다.
 * 실패하면 정해진 코드를 담은 BillingRequestError로 reject 한다 (네트워크 NETWORK, 해석 불가 UNKNOWN).
 */
export interface BillingGateway {
  /** 계정의 customerKey (형식 검증을 통과한 값) */
  prepare: (interval: PlanInterval) => Promise<{ customerKey: string }>;
  confirm: (request: BillingConfirmRequest) => Promise<void>;
  cancel: () => Promise<void>;
  resume: () => Promise<void>;
}
