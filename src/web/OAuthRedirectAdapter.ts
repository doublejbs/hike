import { validateAuthorizeUrl } from '@shared/cloud/AuthorizeUrlValidator';
import type { HikeApi } from '@shared/ipc/HikeApi';

/** 어댑터가 쓰는 window.location 부분 (테스트에서 주입) */
export interface OAuthLocation {
  readonly origin: string;
  readonly pathname: string;
  assign: (url: string) => void;
}

interface OAuthRedirectDependencies {
  /** 호출 시점의 주소 (브라우저: window.location) */
  getLocation: () => OAuthLocation;
  /** 검증된 Supabase origin. 설정이 없으면 null (로그인 거부) */
  supabaseOrigin: string | null;
}

export type OAuthRedirectApi = Pick<HikeApi, 'getOAuthRedirectUrl' | 'beginOAuth'>;

/**
 * 웹 로그인: 현재 페이지(origin + pathname)를 redirect URL로 삼고, 인가 URL로 페이지를 이동시킨다.
 * 이동 후에는 이 페이지가 사라지므로 beginOAuth는 resolve 하지 않는다.
 */
export const createOAuthRedirectAdapter = ({
  getLocation,
  supabaseOrigin,
}: OAuthRedirectDependencies): OAuthRedirectApi => ({
  getOAuthRedirectUrl: async () => {
    const location = getLocation();

    return `${location.origin}${location.pathname}`;
  },
  beginOAuth: async (authorizeUrl) => {
    const url = validateAuthorizeUrl(authorizeUrl, supabaseOrigin);

    getLocation().assign(url);

    return new Promise<never>(() => undefined);
  },
});
