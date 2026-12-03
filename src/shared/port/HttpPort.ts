import type { HttpMethod } from './HttpMethod';

export interface HttpRequestOptions {
  method?: HttpMethod;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  /** 바깥에서 요청을 취소할 때 쓰는 신호 (타임아웃과 함께 적용) */
  signal?: AbortSignal;
}

/**
 * JSON 응답을 받는 HTTP 포트. 데스크탑은 Node fetch(일반 User-Agent), 웹은 브라우저 fetch가 구현한다.
 * 2xx가 아니거나 타임아웃·네트워크 오류면 reject 한다.
 */
export interface HttpPort {
  fetchJson: (url: string, options?: HttpRequestOptions) => Promise<unknown>;
}
