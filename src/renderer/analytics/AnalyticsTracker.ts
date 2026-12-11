import type { AnalyticsEvent } from './AnalyticsEvent';
import type { AnalyticsLayout } from './AnalyticsLayout';
import type { AnalyticsPlatform } from './AnalyticsPlatform';
import { sanitizeAnalyticsProps } from './AnalyticsProps';

/** ridgeline_track_event 인자 (F34) */
export interface TrackEventArgs {
  p_name: AnalyticsEvent;
  p_visitor_id: string;
  p_session_id: string;
  p_platform: AnalyticsPlatform;
  p_layout: AnalyticsLayout | null;
  p_props: Record<string, string | number | boolean>;
}

export interface AnalyticsTrackerDependencies {
  /** 보낼지 (서버 설정이 있고 개발 빌드가 아닐 때) */
  isEnabled: boolean;
  platform: AnalyticsPlatform;
  getVisitorId: () => string;
  getSessionId: () => string;
  /** 보낼 때의 화면 배치 (웹만, 그 밖은 null) */
  getLayout: () => AnalyticsLayout | null;
  send: (args: TrackEventArgs) => Promise<void>;
}

export type TrackEvent = (name: AnalyticsEvent, props?: Record<string, unknown>) => void;

/** 이벤트 기록기: 보내지 않는 조건이면 아무것도 하지 않고, 보내기 실패는 조용히 버린다 (테스트 대상) */
export const createAnalyticsTracker = (deps: AnalyticsTrackerDependencies): TrackEvent => (name, props) => {
  if (!deps.isEnabled) {
    return;
  }

  try {
    const args: TrackEventArgs = {
      p_name: name,
      p_visitor_id: deps.getVisitorId(),
      p_session_id: deps.getSessionId(),
      p_platform: deps.platform,
      p_layout: deps.getLayout(),
      p_props: sanitizeAnalyticsProps(props),
    };

    deps.send(args).catch(() => undefined);
  } catch {
    // 기록 실패는 화면 동작에 영향을 주지 않는다
  }
};
