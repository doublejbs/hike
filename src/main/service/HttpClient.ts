import type { HttpPort, HttpRequestOptions } from '@shared/port/HttpPort';
import { requestJsonWithFetch } from '@shared/service/FetchJsonRequest';

/** 모든 외부 요청에 붙이는 일반 User-Agent. 개인정보(이메일·사용자명 등)를 절대 넣지 않는다. */
const USER_AGENT = 'TrailStudio/0.1 (desktop hiking planner)';
const DEFAULT_HEADERS = { 'User-Agent': USER_AGENT };

/** 데스크탑(main 프로세스) HttpPort 어댑터: Node fetch + 일반 User-Agent */
export const NODE_HTTP_CLIENT: HttpPort = {
  fetchJson: async (url: string, options: HttpRequestOptions = {}) =>
    requestJsonWithFetch(url, options, DEFAULT_HEADERS),
};
