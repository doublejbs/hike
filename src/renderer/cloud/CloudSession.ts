import type { ClockPort } from '@shared/port/ClockPort';
import { SYSTEM_CLOCK } from '@shared/port/SystemClock';
import { BetaAccessRepository } from './BetaAccessRepository';
import type { BillingGateway } from './BillingGateway';
import type { CloudGateway } from './CloudGateway';
import { CloudMountainRepository } from './CloudMountainRepository';
import { CloudPlanLibrary } from './CloudPlanLibrary';
import { CloudPlanRepository } from './CloudPlanRepository';
import { CloudSettingsRepository } from './CloudSettingsRepository';
import { SubscriptionRepository } from './SubscriptionRepository';

/** 로그인한 계정 하나의 저장소 묶음. 계정이 바뀌면 새로 만든다 */
export interface CloudSession {
  userId: string;
  /** 계획 목록·저장·삭제·가져오기 (검증·정렬·updatedAt 갱신, 저장소: plans 테이블). 실패는 호출마다 reject */
  plans: CloudPlanLibrary;
  mountains: CloudMountainRepository;
  settings: CloudSettingsRepository;
  /** 구독 상태 읽기 (subscriptions 본인 행) */
  subscriptions: SubscriptionRepository;
  /** 베타 기간 전체 개방 설정 읽기 (app_settings, F14-B) */
  betaAccess: BetaAccessRepository;
  /** 결제 Edge Function. 연결하지 않았으면(데스크탑) null — 결제 요청은 NOT_CONFIGURED */
  billing: BillingGateway | null;
}

export interface CloudSessionOptions {
  clock?: ClockPort;
  /** 결제 Edge Function (웹만). 데스크탑은 주지 않는다 — 구독 상태를 읽기만 한다 */
  billing?: BillingGateway | null;
}

export const createCloudSession = (
  userId: string,
  gateway: CloudGateway,
  { clock = SYSTEM_CLOCK, billing = null }: CloudSessionOptions = {},
): CloudSession => ({
  userId,
  plans: new CloudPlanLibrary({ repository: new CloudPlanRepository(gateway), clock }),
  mountains: new CloudMountainRepository(gateway),
  settings: new CloudSettingsRepository(gateway),
  subscriptions: new SubscriptionRepository(gateway),
  betaAccess: new BetaAccessRepository(gateway),
  billing,
});

let activeSession: CloudSession | null = null;

/**
 * 현재 로그인 세션. 비동기 작업은 시작할 때 세션을 잡아 두고, 끝난 뒤 이 값과 다르면
 * (로그아웃·계정 전환) 결과를 버린다 — 이전 계정의 데이터가 화면에 남지 않게.
 */
export const getActiveCloudSession = (): CloudSession | null => activeSession;

export const setActiveCloudSession = (session: CloudSession | null): void => {
  activeSession = session;
};

/** 시작할 때 잡아 둔 세션이 아직 현재 세션인지 */
export const isActiveCloudSession = (session: CloudSession): boolean => activeSession === session;
