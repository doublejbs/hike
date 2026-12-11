// Supabase Edge Function 진입 파일. Supabase가 함수 진입 파일을 supabase/functions/<이름>/index.ts로 찾으므로
// 이 파일들만 프로젝트의 index.ts 금지 규칙의 예외다. 로직은 두지 않는다 (_shared/AccountDeletion.ts).
import { startBillingFunction } from '../_shared/BillingDenoRuntime.ts';
import { BillingFunctionName } from '../_shared/BillingFunctionName.ts';

startBillingFunction(BillingFunctionName.ACCOUNT_DELETE);
