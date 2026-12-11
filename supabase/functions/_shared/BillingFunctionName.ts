/** 결제 Edge Function 이름 (supabase/functions/<이름>/ 디렉터리, 클라이언트 functions.invoke 이름과 같다) */
export enum BillingFunctionName {
  PREPARE = 'billing-prepare',
  CONFIRM = 'billing-confirm',
  CANCEL = 'billing-cancel',
  RESUME = 'billing-resume',
  RENEW = 'billing-renew',
  WEBHOOK = 'billing-webhook',
  /** 계정 삭제 (F35 — 빌링키 정리 후 계정 삭제) */
  ACCOUNT_DELETE = 'account-delete',
}
