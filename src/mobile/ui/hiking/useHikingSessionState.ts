import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRouteProgressIndex } from '@shared/domain/field/RouteProgressCalculator';
import { evaluateSunsetRisk } from '@shared/domain/field/SunsetRisk';
import type { SunsetRisk } from '@shared/domain/field/SunsetRisk';
import type { LocationFix } from '@shared/model/LocationFix';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { HikingLocationStatus } from '@mobile/model/HikingLocationStatus';
import { LocationPermissionResult } from '@mobile/model/LocationPermissionResult';
import type { LocationWatchErrorKind } from '@mobile/model/LocationWatchErrorKind';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import type { StopLocationWatch } from '@mobile/port/LocationPort';
import { describeLocationWatchError, LOCATION_WATCH_FAILED_MESSAGE } from '@mobile/util/HikingDisplay';
import {
  applyLocationFix,
  applyOffRouteTick,
  createHikingSession,
  getAcceptedFixAgeMs,
  isAcceptedFixStale,
} from '@mobile/util/HikingSession';
import type { HikingSessionUpdate } from '@mobile/util/HikingSession';
import { loadOffRouteThreshold, saveOffRouteThreshold } from '@mobile/util/OffRouteThresholdStorage';
import { getDeviceStorage } from '@mobile/util/DeviceStorage';

/** 새 점이 오지 않아도 이탈 지속 시간(30초)을 세고 일몰까지 남은 시간을 갱신하는 주기 (ms) */
export const HIKING_TICK_MS = 5_000;

/**
 * 산행 세션 (docs/MobileSpec.md 12.1–12.6): 화면 메모리에만 둔다.
 * - 마운트하면 화면 꺼짐 방지를 켜고 위치 권한을 요청한다. 거부되면 DENIED, 대략적 위치만이면 APPROXIMATE_ONLY,
 *   위치 서비스가 꺼져 요청이 실패하면 FAILED(모두 안내 + 다시 시도), 정확한 위치가 허용되면 연속 감시.
 * - 받은 점은 거르기 → 진행률 → 이탈 판정(applyLocationFix). 5초마다 마지막 경로까지 거리로 이탈 판정·도착 예상을
 *   한 번 더 한다(applyOffRouteTick). 마지막 채택 점이 60초보다 오래되면 이탈 시간 세기만 멈추고 약한 신호 안내(staleFixAgeMs).
 * - 이탈로 바뀌는 순간에만 경고 진동 1회. 일몰 위험은 마지막 채택 점·도착 예상으로 판정한다(진행률이 없으면 판정하지 않음).
 * - 언마운트하면 감시 중지·화면 꺼짐 허용·주기 타이머 해제.
 * 기기 기능은 ports로 주입받는다(실제 앱: Capacitor 어댑터).
 */
export const useHikingSessionState = (plan: RoutePlan, ports: HikingDevicePorts) => {
  // 계획이 바뀌면(id·수정일) 셸이 상세를 다시 마운트하므로 경로 색인은 마운트할 때 한 번만 만든다
  const [routeIndex] = useState(() => createRouteProgressIndex(plan.path));
  const [thresholdMeters, setThresholdMeters] = useState(() => loadOffRouteThreshold(getDeviceStorage()));
  const [locationStatus, setLocationStatus] = useState(HikingLocationStatus.REQUESTING);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [session, setSession] = useState(createHikingSession);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [permissionAttempt, setPermissionAttempt] = useState(0);
  // 위치 콜백·타이머는 최신 값을 ref로 읽는다 (감시를 다시 시작하지 않게)
  const sessionRef = useRef(session);
  const thresholdRef = useRef(thresholdMeters);
  const routeIndexRef = useRef(routeIndex);
  const hapticsRef = useRef(ports.haptics);

  useEffect(() => {
    thresholdRef.current = thresholdMeters;
    routeIndexRef.current = routeIndex;
    hapticsRef.current = ports.haptics;
  });

  /** 세션 갱신을 반영하고, 이탈로 바뀌었으면 진동 1회 */
  const commitUpdate = useCallback((update: HikingSessionUpdate) => {
    sessionRef.current = update.session;
    setSession(update.session);

    if (update.didEnterOffRoute) {
      void hapticsRef.current.vibrateWarning();
    }
  }, []);

  const handleFix = useCallback(
    (fix: LocationFix) => {
      const receivedMs = Date.now();

      commitUpdate(
        applyLocationFix(sessionRef.current, fix, routeIndexRef.current, thresholdRef.current, receivedMs),
      );
      setNowMs(receivedMs);
      setLocationError(null);
    },
    [commitUpdate],
  );

  const handleLocationError = useCallback((kind: LocationWatchErrorKind) => {
    setLocationError(describeLocationWatchError(kind));
  }, []);

  // 상세가 열려 있는 동안 화면 꺼짐 방지 (목록·다른 탭으로 가면 언마운트되며 끈다)
  useEffect(() => {
    const keepAwakePort = ports.keepAwake;

    void keepAwakePort.keepAwake();

    return () => {
      void keepAwakePort.allowSleep();
    };
  }, [ports.keepAwake]);

  // 권한 요청 → 연속 감시. 다시 시도(permissionAttempt)하면 처음부터
  useEffect(() => {
    const locationPort = ports.location;
    let isCancelled = false;
    let stopWatch: StopLocationWatch | null = null;

    const startWatching = async () => {
      setLocationStatus(HikingLocationStatus.REQUESTING);

      const permission = await locationPort.requestPermission();

      if (isCancelled) {
        return;
      }

      if (permission === LocationPermissionResult.DENIED) {
        setLocationStatus(HikingLocationStatus.DENIED);

        return;
      }

      if (permission === LocationPermissionResult.APPROXIMATE_ONLY) {
        setLocationStatus(HikingLocationStatus.APPROXIMATE_ONLY);

        return;
      }

      if (permission === LocationPermissionResult.UNAVAILABLE) {
        setLocationStatus(HikingLocationStatus.FAILED);
        setLocationError(LOCATION_WATCH_FAILED_MESSAGE);

        return;
      }

      try {
        const stop = await locationPort.watch(handleFix, handleLocationError);

        if (isCancelled) {
          await stop();

          return;
        }

        stopWatch = stop;
        setLocationStatus(HikingLocationStatus.WATCHING);
      } catch {
        if (!isCancelled) {
          setLocationStatus(HikingLocationStatus.FAILED);
          setLocationError(LOCATION_WATCH_FAILED_MESSAGE);
        }
      }
    };

    void startWatching();

    return () => {
      isCancelled = true;

      if (stopWatch !== null) {
        void stopWatch();
      }
    };
  }, [ports.location, permissionAttempt, handleFix, handleLocationError]);

  // 점이 끊겨도 이탈 지속 시간이 흐르게 마지막 경로까지 거리로 주기 판정 (점이 60초보다 오래되면 멈춘다)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const tickMs = Date.now();

      commitUpdate(applyOffRouteTick(sessionRef.current, thresholdRef.current, tickMs));
      setNowMs(tickMs);
    }, HIKING_TICK_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [commitUpdate]);

  const { progress, acceptedFix } = session;
  const sunset = useMemo<SunsetRisk | null>(() => {
    if (progress === null || acceptedFix === null) {
      return null;
    }

    return evaluateSunsetRisk({ point: acceptedFix, nowMs, arrivalMs: progress.arrivalMs });
  }, [progress, acceptedFix, nowMs]);

  // 오래된 점 판정은 GPS 측정 시각이 아니라 점을 받은 기기 시각(acceptedAtMs) 기준
  const staleFixAgeMs = isAcceptedFixStale(session, nowMs) ? getAcceptedFixAgeMs(session, nowMs) : null;

  const handleRetryPermission = () => {
    setLocationError(null);
    setPermissionAttempt((attempt) => attempt + 1);
  };

  const handleSelectThreshold = (meters: number) => {
    setThresholdMeters(saveOffRouteThreshold(getDeviceStorage(), meters));
  };

  return {
    session,
    nowMs,
    sunset,
    hasRoute: routeIndex !== null,
    /** 고도 그래프용 경로 프로파일 (진행률 색인과 같은 표본). 경로가 2점 미만이면 null */
    routeProfile: routeIndex?.profile ?? null,
    locationStatus,
    locationError,
    staleFixAgeMs,
    thresholdMeters,
    handleRetryPermission,
    handleSelectThreshold,
  };
};
