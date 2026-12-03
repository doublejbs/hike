import type { AuthChangeEvent, SupabaseClient } from '@supabase/supabase-js';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import { toAccountUser } from './AccountUserMapper';
import type { AuthChangeListener, AuthPort } from './AuthPort';
import type { AuthSessionLocation } from './AuthSessionStorage';
import { clearAuthSessionItems, hasAuthSessionItem } from './AuthSessionStorage';
import { toCloudRequestError } from './CloudRequestError';

/** supabase-js 이벤트 → 알림 종류. 구독 시 곧바로 오는 INITIAL_SESSION은 restoreSession이 맡으므로 없다 */
const EVENT_KINDS: Partial<Record<AuthChangeEvent, AuthChangeKind>> = {
  SIGNED_IN: AuthChangeKind.SIGNED_IN,
  SIGNED_OUT: AuthChangeKind.SIGNED_OUT,
  TOKEN_REFRESHED: AuthChangeKind.TOKEN_REFRESHED,
  USER_UPDATED: AuthChangeKind.USER_UPDATED,
};
const INITIAL_SESSION_EVENT: AuthChangeEvent = 'INITIAL_SESSION';

/** 알림 종류. 그 밖의 이벤트는 세션이 없으면 로그아웃으로 보고, 있으면 무시(null)한다 (순수 함수 — 테스트 대상) */
export const toAuthChangeKind = (event: AuthChangeEvent, hasSession: boolean): AuthChangeKind | null => {
  if (event === INITIAL_SESSION_EVENT) {
    return null;
  }

  return EVENT_KINDS[event] ?? (hasSession ? null : AuthChangeKind.SIGNED_OUT);
};

/**
 * supabase-js Auth의 AuthPort 구현. 오류는 분류만 남기고 원문·토큰은 버린다.
 * sessionLocation은 signOut이 실패했는데 세션 항목이 남아 있을 때 직접 지울 세션 저장 위치다.
 */
export const createSupabaseAuthPort = (
  client: SupabaseClient,
  sessionLocation: AuthSessionLocation,
): AuthPort => {
  const clearLocalSession = (): void => {
    clearAuthSessionItems(sessionLocation.storage, sessionLocation.storageKey);
  };
  const hasSessionItem = (): boolean =>
    hasAuthSessionItem(sessionLocation.storage, sessionLocation.storageKey);

  return {
    getSessionUser: async () => {
      const { data, error } = await client.auth.getSession();

      if (error) {
        throw toCloudRequestError(error);
      }

      return data.session ? toAccountUser(data.session.user) : null;
    },
    startOAuth: async (provider, redirectTo) => {
      const { data, error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true },
      });

      if (error || !data.url) {
        throw toCloudRequestError(error);
      }

      return { url: data.url, flowId: data.flowId ?? null };
    },
    exchangeCode: async (code, flowId) => {
      const { data, error } = await client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);

      if (error) {
        throw toCloudRequestError(error);
      }

      return toAccountUser(data.user);
    },
    signOut: async () => {
      try {
        // local: auth-js(2.120)는 이 기기의 세션을 먼저 지우고 SIGNED_OUT을 알린 뒤 서버에 refresh token 폐기를 요청한다
        const { error } = await client.auth.signOut({ scope: 'local' });

        if (!error) {
          return false;
        }

        // 오류 결과(서버 요청의 네트워크 오류 등)는 보통 로컬 세션을 이미 지우고 SIGNED_OUT을 알린 뒤다.
        // 세션 항목이 이미 없으면 지우지 않는다 — 서버 요청을 기다리는 사이 다시 로그인했다면 새 세션·진행 중 verifier를 지우게 된다
        if (!hasSessionItem()) {
          return false;
        }

        clearLocalSession();

        return true;
      } catch {
        // 잠금 시간 초과·초기화 실패 등으로 throw 해도 로그아웃은 끝나야 한다. 세션 항목이 남아 있을 때만 직접 지우고,
        // SIGNED_OUT 알림을 장담할 수 없으므로 항상 true를 돌려준다(앱이 그 정리를 직접 한다)
        if (hasSessionItem()) {
          clearLocalSession();
        }

        return true;
      }
    },
    clearLocalSession,
    subscribe: (listener: AuthChangeListener) => {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        const kind = toAuthChangeKind(event, session !== null);

        if (kind === null) {
          return;
        }

        const user = session ? toAccountUser(session.user) : null;

        // 콜백 안에서 다른 Supabase 호출(조회)을 바로 하면 Auth 잠금과 엉킬 수 있어 다음 틱으로 미룬다
        setTimeout(() => listener(kind, user), 0);
      });

      return () => {
        data.subscription.unsubscribe();
      };
    },
  };
};
