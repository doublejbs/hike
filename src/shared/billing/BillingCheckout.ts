import type { BillingCheckoutMode } from './BillingCheckoutMode';
import type { PlanInterval } from './PlanInterval';

/** 플랫폼이 알려 주는 결제 시작 정보 (HikeApi.getBillingCheckout) */
export interface BillingCheckout {
  mode: BillingCheckoutMode;
  /** 결제를 시작할 수 있는지 (웹: 클라이언트 키 형식이 맞음, 데스크탑: 공개 웹 주소가 있음) */
  isReady: boolean;
  /** EXTERNAL_SITE에서 시스템 브라우저로 열 구독 화면 주소 (`<공개 웹 주소>/?subscribe=1`). 그 밖은 null */
  subscribePageUrl: string | null;
}

/** 결제창(빌링 인증) 요청. customerKey는 billing-prepare 응답이며 로그·스토어에 남기지 않는다 */
export interface BillingAuthRequest {
  customerKey: string;
  interval: PlanInterval;
  customerEmail: string | null;
  customerName: string | null;
  /** 숫자만 남긴 휴대폰 번호 (CustomerPhone.normalizeCustomerPhone). 결제창에만 넘기고 저장하지 않는다 */
  customerPhone: string | null;
}
