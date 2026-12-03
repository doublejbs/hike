import { validateTossClientKey } from '../billing/TossClientKey';
import { TossClientKeyStatus } from '../billing/TossClientKeyStatus';
import { parseCloudConfig } from './CloudConfig';
import { CloudConfigIssue } from './CloudConfigIssue';

/** 비밀 키로 빌드·dev 서버를 시작하려 할 때의 안내 (키 값은 넣지 않는다) */
export const SECRET_KEY_BUILD_ERROR_MESSAGE =
  'VITE_SUPABASE_ANON_KEY 에 service_role/secret 키가 들어 있습니다. 클라이언트에는 anon/publishable 키만 넣을 수 있습니다. 이 키가 노출됐다면 Supabase 에서 재발급하세요.';

/** 토스페이먼츠 시크릿 키로 빌드·dev 서버를 시작하려 할 때의 안내 (키 값은 넣지 않는다) */
export const TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE =
  'VITE_TOSS_CLIENT_KEY 에 토스페이먼츠 시크릿 키(_sk_·_gsk_)가 들어 있습니다. 클라이언트에는 API 개별 연동 클라이언트 키(test_ck_·live_ck_)만 넣을 수 있습니다. 이 키가 노출됐다면 토스페이먼츠 개발자센터에서 재발급하세요.';

/**
 * 빌드 설정(electron.vite.config.ts·vite.web.config.ts)이 loadEnv 결과를 검사한다.
 * VITE_* 는 번들에 정적으로 치환되므로, 앱이 설정을 무효 처리하더라도 비밀 키 문자열이 산출물에 남는다.
 * 그래서 비밀 키(CloudConfigIssue.SECRET_KEY, 또는 VITE_TOSS_CLIENT_KEY의 토스 시크릿 키)면 안내 문구를, 아니면 null을 돌려준다
 * (설정 없음·형식 오류는 막지 않는다).
 */
export const findSecretKeyBuildError = (env: Record<string, string | undefined>): string | null => {
  const result = parseCloudConfig({
    url: env.VITE_SUPABASE_URL,
    anonKey: env.VITE_SUPABASE_ANON_KEY,
    providers: env.VITE_AUTH_PROVIDERS,
  });

  if (!result.ok && result.issues.includes(CloudConfigIssue.SECRET_KEY)) {
    return SECRET_KEY_BUILD_ERROR_MESSAGE;
  }

  // 결제 클라이언트 키도 같은 이유로 시크릿 키면 막는다 (없음·형식 오류는 막지 않고 앱이 "결제 준비 안 됨"을 보인다)
  if (validateTossClientKey(env.VITE_TOSS_CLIENT_KEY) === TossClientKeyStatus.SECRET_KEY) {
    return TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE;
  }

  return null;
};

/** 비밀 키면 build·serve 모두 실패시킨다 (키 값 없는 한글 메시지로 throw) */
export const assertClientSafeCloudEnv = (env: Record<string, string | undefined>): void => {
  const message = findSecretKeyBuildError(env);

  if (message !== null) {
    throw new Error(message);
  }
};
