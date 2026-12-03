import { computeBearing } from '@shared/domain/geo/GeoMath';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { sampleProfileAt } from '@renderer/util/ProfileMath';

/** HUD용 방위 계산 전방 거리 (m) */
const HEADING_LOOK_AHEAD = 60;

/** 가상 등산 현재 위치의 계기 값 */
export const useFlythroughReadout = () => {
  const distance = useFlythroughStore((state) => state.distance);
  const profile = useRouteStore((state) => state.profile);
  const times = useRouteStore((state) => state.times);
  const departure = useRouteStore((state) => state.departure);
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
  const departureTime = new Date(departure).getTime();
  const eta = sample && Number.isFinite(departureTime) ? new Date(departureTime + sample.elapsed * 1000) : null;

  return { sample, total, heading, eta, totalTime: times.at(-1) ?? 0 };
};
