import type { HttpPort, HttpRequestOptions } from '@shared/port/HttpPort';
import { requestJsonWithFetch } from '@shared/service/FetchJsonRequest';

/** 브라우저는 User-Agent를 바꿀 수 없으므로 기본 헤더를 더하지 않는다 (개인정보·쿠키도 보내지 않는다) */
const DEFAULT_HEADERS: Record<string, string> = {};

/** 웹 HttpPort 어댑터: 브라우저 fetch (CORS) */
export const BROWSER_HTTP_ADAPTER: HttpPort = {
  fetchJson: async (url: string, options: HttpRequestOptions = {}) =>
    requestJsonWithFetch(url, options, DEFAULT_HEADERS),
};
