import { HttpMethod } from '../port/HttpMethod';
import type { HttpRequestOptions } from '../port/HttpPort';

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * 전역 fetch(Node 20+·브라우저 공용)로 JSON 응답을 받는다. 타임아웃(AbortController)과 기본 헤더를 적용하고 2xx가 아니면 던진다.
 * (오류 메시지는 내부 기록용 — 각 서비스가 사용자에게 보일 한글 메시지로 바꾼다)
 * options.signal이 취소되면 타임아웃 전이라도 요청을 중단한다. 어댑터가 플랫폼별 기본 헤더만 다르게 넘긴다.
 */
export const requestJsonWithFetch = async (
  url: string,
  options: HttpRequestOptions,
  defaultHeaders: Record<string, string>,
): Promise<unknown> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const externalSignal = options.signal;
  const handleExternalAbort = () => controller.abort();

  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', handleExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: options.method ?? HttpMethod.GET,
      headers: { Accept: 'application/json', ...defaultHeaders, ...options.headers },
      body: options.body,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP 응답 오류 ${response.status}: ${url}`);
    }

    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', handleExternalAbort);
  }
};
