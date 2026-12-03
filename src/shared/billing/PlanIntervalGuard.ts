import { PlanInterval } from './PlanInterval';

const KNOWN_INTERVALS = new Set<string>(Object.values(PlanInterval));

/** 알려진 구독 주기 문자열인지 (DB 행·결제 복귀 주소·화면 입력 검증 공용) */
export const isPlanInterval = (value: unknown): value is PlanInterval =>
  typeof value === 'string' && KNOWN_INTERVALS.has(value);
