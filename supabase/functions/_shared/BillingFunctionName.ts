/** 결제 Edge Function 이름 (supabase/functions/<이름>/ 디렉터리, 클라이언트 functions.invoke 이름과 같다) */
export enum BillingFunctionName {
  PREPARE = 'billing-prepare',
  CONFIRM = 'billing-confirm',
  CANCEL = 'billing-cancel',
  RESUME = 'billing-resume',
  RENEW = 'billing-renew',
  WEBHOOK = 'billing-webhook',
}
