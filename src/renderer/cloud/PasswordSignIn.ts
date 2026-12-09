import type { SupabaseClient } from '@supabase/supabase-js';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { toCloudErrorMessage } from '@shared/cloud/CloudErrorMessage';
import type { AccountUser } from '@renderer/model/AccountUser';
import { toAccountUser } from './AccountUserMapper';
import { getCloudErrorKind, toCloudRequestError } from './CloudRequestError';

/** 이메일·비밀번호가 맞지 않을 때 (어느 쪽이 틀렸는지는 알리지 않는다) */
export const PASSWORD_SIGN_IN_FAILED_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다.';

/**
 * 이메일·비밀번호 로그인 (운영자가 발급한 계정만 — 앱에서 가입은 받지 않는다).
 * 실패하면 분류된 CloudRequestError로 reject 한다. 비밀번호·토큰을 밖으로 내지 않는다.
 */
export type PasswordSignIn = (email: string, password: string) => Promise<AccountUser>;

export const createSupabasePasswordSignIn =
  (client: SupabaseClient): PasswordSignIn =>
  async (email, password) => {
    const { data, error } = await client.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      throw toCloudRequestError(error);
    }

    return toAccountUser(data.user);
  };

/** 실패 안내: 네트워크만 구분하고 나머지는 자격 증명 오류로 안내한다. 원문은 쓰지 않는다 */
export const toPasswordSignInErrorMessage = (error: unknown): string =>
  getCloudErrorKind(error) === CloudErrorKind.NETWORK
    ? toCloudErrorMessage(CloudErrorKind.NETWORK)
    : PASSWORD_SIGN_IN_FAILED_MESSAGE;
