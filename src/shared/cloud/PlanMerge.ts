import { SUBSCRIBER_PLAN_LIMIT } from '../billing/Entitlement';
import type { RoutePlan } from '../model/RoutePlan';

/** 계정당 계획 최대 개수 (구독자 한도 — 마이그레이션 트리거와 같은 값). 무료 계정은 호출자가 현재 권한의 한도를 넘긴다 */
export const PLAN_LIMIT = SUBSCRIBER_PLAN_LIMIT;

export interface PlanImportSelection {
  /** 서버에 upsert할 계획 (updatedAt 내림차순) */
  toUpload: RoutePlan[];
  /** 올리지 않는 로컬 계획 수 (서버가 같거나 최신·날짜 해석 불가·한도 초과·로컬 중복 id) */
  skippedCount: number;
}

interface Candidate {
  plan: RoutePlan;
  time: number;
}

const byNewest = (a: Candidate, b: Candidate): number => b.time - a.time;

/** 로컬 id별로 updatedAt이 가장 최신이고 날짜를 해석할 수 있는 계획만 남긴다 */
const pickLatestLocal = (localPlans: RoutePlan[]): Map<string, Candidate> => {
  const latest = new Map<string, Candidate>();

  for (const plan of localPlans) {
    const time = Date.parse(plan.updatedAt);
    const current = latest.get(plan.id);

    if (Number.isNaN(time)) {
      continue;
    }

    if (current === undefined || time > current.time) {
      latest.set(plan.id, { plan, time });
    }
  }

  return latest;
};

/**
 * 기기 계획 가져오기 대상을 고른다.
 * - 서버에 같은 id가 없으면 올리고, 있으면 로컬 updatedAt이 엄격히 더 최신일 때만 올린다(덮어쓰기).
 * - 로컬·서버 어느 쪽이든 updatedAt을 해석할 수 없으면 건너뛴다.
 * - 새 id는 서버 총개수가 remoteLimit을 넘지 않는 만큼만, updatedAt 최신순으로 올린다. 덮어쓰기는 개수를 늘리지 않는다.
 * - remoteCount: 서버의 실제 행 수(검증 전 — 깨진 행도 한도에 포함). 없으면 remotePlans의 id 수로 센다.
 */
export const selectPlansToImport = (
  localPlans: RoutePlan[],
  remotePlans: RoutePlan[],
  remoteLimit: number = PLAN_LIMIT,
  remoteCount?: number,
): PlanImportSelection => {
  const remoteTimes = new Map<string, number>();

  for (const plan of remotePlans) {
    remoteTimes.set(plan.id, Date.parse(plan.updatedAt));
  }

  const overwrites: Candidate[] = [];
  const additions: Candidate[] = [];

  for (const candidate of pickLatestLocal(localPlans).values()) {
    const remoteTime = remoteTimes.get(candidate.plan.id);

    if (remoteTime === undefined) {
      additions.push(candidate);
    } else if (!Number.isNaN(remoteTime) && candidate.time > remoteTime) {
      overwrites.push(candidate);
    }
  }

  const usedSlots = Math.max(remoteCount ?? 0, remoteTimes.size);
  const availableSlots = Math.max(0, remoteLimit - usedSlots);
  const selected = [...overwrites, ...additions.sort(byNewest).slice(0, availableSlots)].sort(byNewest);

  return {
    toUpload: selected.map((candidate) => candidate.plan),
    skippedCount: localPlans.length - selected.length,
  };
};
