import { validatePortOneChannelKey, validatePortOneStoreId } from '../billing/PortOneClientConfig';
import { PortOneClientValueStatus } from '../billing/PortOneClientValueStatus';
import { parseCloudConfig } from './CloudConfig';
import { CloudConfigIssue } from './CloudConfigIssue';

/** 비밀 키로 빌드·dev 서버를 시작하려 할 때의 안내 (키 값은 넣지 않는다) */
export const SECRET_KEY_BUILD_ERROR_MESSAGE =
  'VITE_SUPABASE_ANON_KEY 에 service_role/secret 키가 들어 있습니다. 클라이언트에는 anon/publishable 키만 넣을 수 있습니다. 이 키가 노출됐다면 Supabase 에서 재발급하세요.';

/** VITE_PORTONE_STORE_ID가 Store ID 형식이 아닐 때의 안내 (값은 넣지 않는다) */
export const PORTONE_STORE_ID_BUILD_ERROR_MESSAGE =
  'VITE_PORTONE_STORE_ID 가 포트원 Store ID 형식(store-<uuid>)이 아닙니다. 클라이언트에는 Store ID와 채널 키만 넣을 수 있습니다. V2 API Secret·웹훅 시크릿을 넣었다면 포트원 콘솔에서 재발급하세요.';

/** VITE_PORTONE_CHANNEL_KEY가 채널 키 형식이 아닐 때의 안내 (값은 넣지 않는다) */
export const PORTONE_CHANNEL_KEY_BUILD_ERROR_MESSAGE =
  'VITE_PORTONE_CHANNEL_KEY 가 포트원 채널 키 형식(channel-key-<uuid>)이 아닙니다. 클라이언트에는 Store ID와 채널 키만 넣을 수 있습니다. V2 API Secret·웹훅 시크릿을 넣었다면 포트원 콘솔에서 재발급하세요.';

/**
 * 빌드 설정(electron.vite.config.ts·vite.web.config.ts)이 loadEnv 결과를 검사한다.
 * VITE_* 는 번들에 정적으로 치환되므로, 앱이 설정을 무효 처리하더라도 비밀 키 문자열이 산출물에 남는다.
 * 그래서 비밀 키(CloudConfigIssue.SECRET_KEY)거나, VITE_PORTONE_* 가 비어 있지 않은데 공개 식별자 형식이 아니면
 * (API Secret 등을 잘못 넣었을 수 있다) 안내 문구를, 아니면 null을 돌려준다 (그 밖의 설정 없음·형식 오류는 막지 않는다).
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

  // 결제 클라이언트 값도 같은 이유로 형식이 다르면 막는다 (비어 있으면 막지 않고 앱이 "결제 준비 안 됨"을 보인다)
  if (validatePortOneStoreId(env.VITE_PORTONE_STORE_ID) === PortOneClientValueStatus.INVALID) {
    return PORTONE_STORE_ID_BUILD_ERROR_MESSAGE;
  }

  if (validatePortOneChannelKey(env.VITE_PORTONE_CHANNEL_KEY) === PortOneClientValueStatus.INVALID) {
    return PORTONE_CHANNEL_KEY_BUILD_ERROR_MESSAGE;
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
