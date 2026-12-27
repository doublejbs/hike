import { createUuid } from '@shared/util/Uuid';
import { getCloudClient } from '@renderer/cloud/CloudClient';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { createSupabaseGateway } from '@renderer/cloud/SupabaseGateway';
import { isCompactWidth } from '@renderer/util/CompactViewport';
import { readRefFromSearch } from '@renderer/cloud/SignupRef';
import { isAutomatedBrowser } from './AnalyticsAutomation';
import { AnalyticsEvent } from './AnalyticsEvent';
import type { IdStorage } from './AnalyticsIdentity';
import { readOrCreateId, SESSION_ID_STORAGE_KEY, VISITOR_ID_STORAGE_KEY } from './AnalyticsIdentity';
import { resolveInternalDevice } from './AnalyticsInternal';
import { AnalyticsLayout } from './AnalyticsLayout';
import { AnalyticsPlatform } from './AnalyticsPlatform';
import { readReferrerHost } from './AnalyticsReferrer';
import type { TrackEvent, TrackEventArgs } from './AnalyticsTracker';
import { createAnalyticsTracker } from './AnalyticsTracker';

let tracker: TrackEvent | null = null;
let visitorId: string | null = null;
let sessionId: string | null = null;

const readStorage = (kind: 'localStorage' | 'sessionStorage'): IdStorage | null => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};

const getVisitorId = (): string => {
  visitorId ??= readOrCreateId(readStorage('localStorage'), VISITOR_ID_STORAGE_KEY, createUuid);

  return visitorId;
};

const getSessionId = (): string => {
  sessionId ??= readOrCreateId(readStorage('sessionStorage'), SESSION_ID_STORAGE_KEY, createUuid);

  return sessionId;
};

/** 내부 기기 여부 (주소를 읽지 못하면 남은 표시만 본다) */
const isInternalDevice = (): boolean => {
  try {
    return resolveInternalDevice(readStorage('localStorage'), window.location.search);
  } catch {
    return false;
  }
};

/** 자동화 브라우저 여부 (읽지 못하면 아니라고 본다) */
const isAutomated = (): boolean => {
  try {
    return isAutomatedBrowser(window.navigator);
  } catch {
    return false;
  }
};

const readWebLayout = (): AnalyticsLayout => (isCompactWidth(window.innerWidth) ? AnalyticsLayout.COMPACT : AnalyticsLayout.WIDE);

const send = async (args: TrackEventArgs): Promise<void> => {
  const gateway = createSupabaseGateway(await getCloudClient());

  await gateway.callRpc(CloudRpc.TRACK_EVENT, { ...args });
};

/** 진입점에서 한 번 부른다 (웹 렌더러 WEB, 모바일 앱 APP — F34). 내부 기기와 자동화 브라우저는 보내지 않는다 */
export const configureAnalytics = (platform: AnalyticsPlatform): void => {
  tracker = createAnalyticsTracker({
    isEnabled: CLOUD_CONFIG_RESULT.ok && !import.meta.env.DEV && !isInternalDevice() && !isAutomated(),
    platform,
    getVisitorId,
    getSessionId,
    getLayout: () => (platform === AnalyticsPlatform.WEB ? readWebLayout() : null),
    send,
  });
};

/** 이벤트를 남긴다. 설정 전·보내지 않는 조건이면 아무것도 하지 않는다 */
export const trackEvent = (name: AnalyticsEvent, props?: Record<string, unknown>): void => {
  tracker?.(name, props);
};

/** 공유 링크 주소 조각 (F31) */
const SHARE_HASH_PREFIX = '#share=';

/**
 * 진입점에서 화면을 띄우기 전에 부른다: 기록기를 설정하고 APP_OPEN(유입 출처·직전 사이트 도메인·공유 링크 여부)을 남긴다.
 * 공유 링크 조각은 본 화면이 열면서 지우므로 그 전에 읽는다
 */
export const startAnalytics = (platform: AnalyticsPlatform): void => {
  configureAnalytics(platform);

  try {
    trackEvent(AnalyticsEvent.APP_OPEN, {
      ref: readRefFromSearch(window.location.search) ?? '',
      referrer: platform === AnalyticsPlatform.WEB ? readReferrerHost(document.referrer, window.location.hostname) : '',
      hasShareLink: window.location.hash.startsWith(SHARE_HASH_PREFIX),
    });
  } catch {
    // 주소를 읽지 못하면 남기지 않는다
  }
};
