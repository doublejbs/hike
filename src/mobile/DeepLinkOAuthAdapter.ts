import { validateAuthorizeUrl } from '@shared/cloud/AuthorizeUrlValidator';
import { OAUTH_MOBILE_REDIRECT_URL, isMobileOAuthCallbackUrl } from '@shared/cloud/OAuthCallback';
import type { HikeApi } from '@shared/ipc/HikeApi';

/**
 * 로그인 시트에서 콜백을 기다리는 최대 시간 (5분).
 * 데스크탑(3분)보다 길다 — 휴대폰의 로그인 시트에서는 계정 선택·2단계 인증(문자·인증 앱 전환)이 끼는 일이 많다.
 */
export const MOBILE_OAUTH_TIMEOUT_MS = 300_000;

/**
 * 시트가 닫힌 뒤(browserFinished) 콜백을 더 기다리는 시간 (ms).
 * Android는 딥링크로 돌아올 때 시트가 먼저 닫히고 콜백 URL이 뒤따라 오기도 하므로, 그 사이 온 콜백을 받는다.
 */
export const BROWSER_FINISHED_GRACE_MS = 800;

const OPEN_FAILED_MESSAGE = '로그인 창을 열지 못했습니다. 다시 시도해 주세요.';

/** 네이티브 리스너 해제 핸들 (Capacitor PluginListenerHandle과 같은 모양) */
export interface ListenerHandle {
  remove: () => Promise<void>;
}

/** 어댑터가 쓰는 네이티브 기능 (실제 앱: @capacitor/app·@capacitor/browser, 테스트: 대역) */
export interface DeepLinkOAuthDependencies {
  /** 검증된 Supabase origin. 설정이 없으면 null (로그인 거부) */
  supabaseOrigin: string | null;
  /** 로그인 시트를 연다 (iOS SFSafariViewController, Android Custom Tabs) */
  openBrowser: (url: string) => Promise<void>;
  /** 로그인 시트를 닫는다 */
  closeBrowser: () => Promise<void>;
  /** 앱이 딥링크 URL로 열릴 때 (App appUrlOpen) */
  addUrlOpenListener: (handler: (url: string) => void) => Promise<ListenerHandle>;
  /** 사용자가 로그인 시트를 닫았을 때 (Browser browserFinished) */
  addBrowserFinishedListener: (handler: () => void) => Promise<ListenerHandle>;
  /** 콜백 대기 상한 (ms). 기본 MOBILE_OAUTH_TIMEOUT_MS */
  timeoutMs?: number;
}

export type DeepLinkOAuthApi = Pick<HikeApi, 'getOAuthRedirectUrl' | 'beginOAuth'>;

/** 진행 중인 대기 하나 */
interface PendingSignIn {
  /** 콜백 URL 또는 null(취소·시간 초과·새 시도)로 끝낸다. 두 번째 호출부터는 무시된다 */
  finish: (url: string | null) => void;
}

/** 네이티브 오류는 무시한다 (이미 닫힌 시트·해제된 리스너) */
const ignoreFailure = async (task: () => Promise<void>): Promise<void> => {
  try {
    await task();
  } catch {
    // 정리 실패는 로그인 결과에 영향을 주지 않는다
  }
};

/**
 * 모바일 로그인: 인가 URL을 로그인 시트로 열고, `trailstudio://auth/callback` 딥링크로 돌아온 URL을 돌려준다.
 * 사용자가 시트를 닫거나(유예 BROWSER_FINISHED_GRACE_MS 뒤) 시간 상한을 넘기거나 새 시도가 시작되면 null. 끝나면 리스너·타이머를 모두 정리한다.
 */
export const createDeepLinkOAuthAdapter = ({
  supabaseOrigin,
  openBrowser,
  closeBrowser,
  addUrlOpenListener,
  addBrowserFinishedListener,
  timeoutMs = MOBILE_OAUTH_TIMEOUT_MS,
}: DeepLinkOAuthDependencies): DeepLinkOAuthApi => {
  let current: PendingSignIn | null = null;

  const beginOAuth = async (authorizeUrl: string): Promise<string | null> => {
    // 검증 실패는 리스너를 등록하거나 브라우저를 열기 전에 던진다
    const url = validateAuthorizeUrl(authorizeUrl, supabaseOrigin);

    // 새 시도는 이전 대기를 null로 끝낸다
    current?.finish(null);

    const handles: ListenerHandle[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    let isDone = false;
    let resolveResult: (value: string | null) => void = () => undefined;
    const result = new Promise<string | null>((resolve) => {
      resolveResult = resolve;
    });

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }

      if (graceTimer !== null) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }

      for (const handle of handles.splice(0)) {
        void ignoreFailure(handle.remove);
      }
    };

    /** 대기를 끝낸 것으로 표시하고 리스너·타이머를 정리한다. 이미 끝났으면 false */
    const abort = (): boolean => {
      if (isDone) {
        return false;
      }

      isDone = true;

      if (current === pending) {
        current = null;
      }

      cleanup();

      return true;
    };

    const pending: PendingSignIn = {
      finish: (value) => {
        if (abort()) {
          resolveResult(value);
        }
      },
    };

    /** 시트를 닫고 끝낸다 (닫기 실패는 무시) */
    const closeAndFinish = (value: string | null) => {
      if (isDone) {
        return;
      }

      pending.finish(value);
      void ignoreFailure(closeBrowser);
    };

    /** 이미 끝난 뒤 등록된 리스너는 바로 해제한다 */
    const keepHandle = (handle: ListenerHandle) => {
      if (isDone) {
        void ignoreFailure(handle.remove);

        return;
      }

      handles.push(handle);
    };

    /** 시트가 닫히면 잠시 뒤 null로 끝낸다 — 그 사이 도착한 콜백 URL이 이긴다 */
    const handleBrowserFinished = () => {
      if (isDone || graceTimer !== null) {
        return;
      }

      graceTimer = setTimeout(() => {
        graceTimer = null;
        pending.finish(null);
      }, BROWSER_FINISHED_GRACE_MS);
    };

    current = pending;

    try {
      keepHandle(
        await addUrlOpenListener((openedUrl) => {
          if (isMobileOAuthCallbackUrl(openedUrl)) {
            closeAndFinish(openedUrl);
          }
        }),
      );
      keepHandle(await addBrowserFinishedListener(handleBrowserFinished));

      // 리스너를 등록하는 사이 새 시도로 끝났으면 브라우저를 열지 않는다
      if (isDone) {
        return await result;
      }

      timer = setTimeout(() => closeAndFinish(null), timeoutMs);
      await openBrowser(url);
    } catch (error) {
      if (!abort()) {
        return await result;
      }

      throw new Error(OPEN_FAILED_MESSAGE, { cause: error });
    }

    return await result;
  };

  return {
    getOAuthRedirectUrl: async () => OAUTH_MOBILE_REDIRECT_URL,
    beginOAuth,
  };
};
