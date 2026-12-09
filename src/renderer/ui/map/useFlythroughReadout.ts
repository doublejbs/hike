import { computeBearing } from '@shared/domain/geo/GeoMath';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useRouteScheduleState } from '@renderer/ui/route/useRouteScheduleState';
import { sampleProfileAt } from '@renderer/util/ProfileMath';
import { resolveRouteElapsed } from '@renderer/util/RouteSchedule';

/** HUD용 방위 계산 전방 거리 (m) */
const HEADING_LOOK_AHEAD = 60;

/**
 * 가상 등산 현재 위치의 계기 값.
 * 시간표를 쓸 수 있는 계정이면 경과·예상 시각·전체 시간을 시간표 기준으로 보이고(F27-C), 잠김이면 Tobler 이동 시간 그대로
 */
export const useFlythroughReadout = () => {
  const distance = useFlythroughStore((state) => state.distance);
  const profile = useRouteStore((state) => state.profile);
  const times = useRouteStore((state) => state.times);
  const departure = useRouteStore((state) => state.departure);
  const waypointDistances = useRouteStore((state) => state.waypointDistances);
  const { timetable } = useRouteScheduleState().schedule;
  const total = profile.at(-1)?.distance ?? 0;
  const sample = sampleProfileAt(profile, times, distance);
  const ahead = sampleProfileAt(profile, times, Math.min(total, distance + HEADING_LOOK_AHEAD));
  const behind = sampleProfileAt(profile, times, Math.max(0, distance - HEADING_LOOK_AHEAD));
  const heading =
    sample && ahead && ahead.distance - sample.distance > 1
      ? computeBearing(sample.point, ahead.point)
      : sample && behind
        ? computeBearing(behind.point, sample.point)
        : 0;
  // 장면 시각(useSceneClockSync)·프로파일 hover와 같은 기준 (F27-C)
  const elapsed = resolveRouteElapsed({ timetable, profile, times, waypointDistances, distance }) ?? 0;
  // 벽시계 경과 — 숙박이 있으면 숙박 대기까지 들어간 출발~최종 도착 (F30)
  const totalTime = timetable ? timetable.totals.elapsedSeconds : (times.at(-1) ?? 0);
  const departureTime = new Date(departure).getTime();
  const eta = sample && Number.isFinite(departureTime) ? new Date(departureTime + elapsed * 1000) : null;

  return { sample, total, heading, eta, elapsed, totalTime };
};
