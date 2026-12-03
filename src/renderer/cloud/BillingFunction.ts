/** 결제 Edge Function 이름 (supabase/functions/) */
export enum BillingFunction {
  PREPARE = 'billing-prepare',
  CONFIRM = 'billing-confirm',
  CANCEL = 'billing-cancel',
  RESUME = 'billing-resume',
}
