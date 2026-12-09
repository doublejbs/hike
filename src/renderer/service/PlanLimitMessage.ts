import { FREE_PLAN_LIMIT, SUBSCRIBER_PLAN_LIMIT } from '@shared/billing/Entitlement';

/** 무료 계정의 새 계획 저장이 한도에 닿았을 때 (서버 plans_row_limit 트리거와 같은 한도) */
export const FREE_PLAN_LIMIT_MESSAGE = `무료는 계획 ${FREE_PLAN_LIMIT}개까지 저장할 수 있습니다. Plus로 ${SUBSCRIBER_PLAN_LIMIT}개까지 저장하거나, 기존 계획을 정리한 뒤 다시 저장해 주세요.`;

/** Plus 소개 (구독 화면 첫 문단) */
export const PLUS_SUMMARY_MESSAGE = `Plus는 가상 등산, GPX 내보내기, 기상·일조 분석, 산행 시간표, 탈출로 분석, 경사·난이도 분석, 다일 산행 계획, 계획 공유, 모바일 오프라인 지도를 열고 계획을 ${SUBSCRIBER_PLAN_LIMIT}개까지 저장합니다(무료 ${FREE_PLAN_LIMIT}개).`;

/** 확대된 계획 한도의 기능 이름 */
export const EXTENDED_PLAN_LIMIT_LABEL = `계획 ${SUBSCRIBER_PLAN_LIMIT}개 저장`;

/** 확대된 계획 한도의 설명 */
export const EXTENDED_PLAN_LIMIT_DESCRIPTION = `무료 계정은 계획을 ${FREE_PLAN_LIMIT}개까지 저장할 수 있습니다. Plus는 ${SUBSCRIBER_PLAN_LIMIT}개까지 저장합니다.`;
