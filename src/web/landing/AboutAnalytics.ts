import { createUuid } from '@shared/util/Uuid';
import type { IdStorage } from '@renderer/analytics/AnalyticsIdentity';
import { readOrCreateId, SESSION_ID_STORAGE_KEY, VISITOR_ID_STORAGE_KEY } from '@renderer/analytics/AnalyticsIdentity';
import { resolveInternalDevice } from '@renderer/analytics/AnalyticsInternal';
import { isAutomatedBrowser } from '@renderer/analytics/AnalyticsAutomation';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { AnalyticsPlatform } from '@renderer/analytics/AnalyticsPlatform';
import { readReferrerHost } from '@renderer/analytics/AnalyticsReferrer';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { readRefFromSearch } from '@renderer/cloud/SignupRef';

const readStorage = (kind: 'localStorage' | 'sessionStorage'): IdStorage | null => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};

/** 소개 페이지 방문 요청 (supabase-js 없이 REST rpc — F34, 순수 함수 — 테스트 대상) */
export const buildAboutViewRequest = (
  origin: string,
  anonKey: string,
  ids: { visitorId: string; sessionId: string },
  search: string,
  referrerHost: string,
): { url: string; init: RequestInit } => ({
  url: `${origin}/rest/v1/rpc/${CloudRpc.TRACK_EVENT}`,
  init: {
    method: 'POST',
    keepalive: true,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_name: AnalyticsEvent.ABOUT_VIEW,
      p_visitor_id: ids.visitorId,
      p_session_id: ids.sessionId,
      p_platform: AnalyticsPlatform.ABOUT,
      p_layout: null,
      p_props: { ref: readRefFromSearch(search) ?? '', referrer: referrerHost },
    }),
  },
});

/** 소개 페이지 방문을 한 번 남긴다. 서버 설정이 없거나 개발 빌드, 내부 기기·자동화 브라우저면 보내지 않고, 실패는 버린다 */
export const trackAboutView = (): void => {
  if (!CLOUD_CONFIG_RESULT.ok || import.meta.env.DEV) {
    return;
  }

  try {
    if (resolveInternalDevice(readStorage('localStorage'), window.location.search) || isAutomatedBrowser(window.navigator)) {
      return;
    }

    const { url, init } = buildAboutViewRequest(
      CLOUD_CONFIG_RESULT.config.origin,
      CLOUD_CONFIG_RESULT.config.anonKey,
      {
        visitorId: readOrCreateId(readStorage('localStorage'), VISITOR_ID_STORAGE_KEY, createUuid),
        sessionId: readOrCreateId(readStorage('sessionStorage'), SESSION_ID_STORAGE_KEY, createUuid),
      },
      window.location.search,
      readReferrerHost(document.referrer, window.location.hostname),
    );

    fetch(url, init).catch(() => undefined);
  } catch {
    // 기록 실패는 페이지 동작에 영향을 주지 않는다
  }
};
