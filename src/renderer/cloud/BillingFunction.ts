/** 결제 Edge Function 이름 (supabase/functions/) */
export enum BillingFunction {
  PREPARE = 'billing-prepare',
  CONFIRM = 'billing-confirm',
  CANCEL = 'billing-cancel',
  RESUME = 'billing-resume',
  /** 계정 삭제 (F35) */
  ACCOUNT_DELETE = 'account-delete',
}
