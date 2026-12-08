const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * 작성 뒤 지난 시간: 1분 미만 "방금", 1시간 미만 "N분 전", 하루 미만 "N시간 전", 그 뒤 "N일 전".
 * 기기 시계가 서버보다 늦어 음수가 되면 "방금"으로 본다.
 */
export const formatFieldReportAge = (createdAtMs: number, nowMs: number): string => {
  const elapsed = Math.max(0, nowMs - createdAtMs);

  if (elapsed < MINUTE_MS) {
    return '방금';
  }

  if (elapsed < HOUR_MS) {
    return `${Math.floor(elapsed / MINUTE_MS)}분 전`;
  }

  if (elapsed < DAY_MS) {
    return `${Math.floor(elapsed / HOUR_MS)}시간 전`;
  }

  return `${Math.floor(elapsed / DAY_MS)}일 전`;
};

/** "3시간 전 제보" (방금이면 "방금 제보") */
export const formatFieldReportAgeLabel = (createdAtMs: number, nowMs: number): string =>
  `${formatFieldReportAge(createdAtMs, nowMs)} 제보`;

/** 만료까지 남은 날: 하루 이상이면 "N일 뒤 사라짐"(올림), 하루 미만이면 "오늘 사라짐", 지났으면 "만료됨" */
export const formatFieldReportExpiry = (expiresAtMs: number, nowMs: number): string => {
  const remaining = expiresAtMs - nowMs;

  if (remaining <= 0) {
    return '만료됨';
  }

  if (remaining < DAY_MS) {
    return '오늘 사라짐';
  }

  return `${Math.ceil(remaining / DAY_MS)}일 뒤 사라짐`;
};
