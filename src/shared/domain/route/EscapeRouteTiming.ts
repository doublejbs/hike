import type { ProfileSample } from '../../model/ProfileSample';
import type { TimetableSettings } from '../../model/TimetableSettings';
import { computeRouteStats } from './RouteStats';
import { PACE_MULTIPLIERS, PACK_MULTIPLIERS, normalizeTimetableSettings } from './TimetableSettingsRules';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/** 탈출로 하나의 고도 기반 값 (F28-C) */
export interface EscapeTiming {
  /** 누적 하강 (m, 양수) */
  descent: number;
  /** Tobler 이동 시간 (초, 휴식 제외) */
  toblerSeconds: number;
}

/** 탈출로 고도 프로파일에서 누적 하강과 Tobler 이동 시간을 구한다 */
export const computeEscapeTiming = (profile: ProfileSample[]): EscapeTiming => {
  const stats = computeRouteStats(profile);

  return { descent: stats.descent, toblerSeconds: stats.durationSeconds };
};

/**
 * 표시할 탈출 시간 (초). 시간표(F27)를 쓸 수 있으면 settings를 넘긴다:
 * 페이스·짐 배율을 곱하고 이동 시간에 비례한 휴식을 더한다(머묾은 없음). null이면 Tobler 시간 그대로
 */
export const resolveEscapeSeconds = (toblerSeconds: number, settings: TimetableSettings | null): number => {
  if (!Number.isFinite(toblerSeconds) || toblerSeconds <= 0) {
    return 0;
  }

  if (!settings) {
    return toblerSeconds;
  }

  const normalized = normalizeTimetableSettings(settings, 0);
  const moving = toblerSeconds * PACE_MULTIPLIERS[normalized.pace] * PACK_MULTIPLIERS[normalized.pack];
  const rest = (moving / SECONDS_PER_HOUR) * normalized.restMinutesPerHour * SECONDS_PER_MINUTE;

  return moving + rest;
};
