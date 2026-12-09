import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { OpenedSharedPlan, PlanShareStatus, SharedPlanEntry } from '@shared/share/PlanShareCodec';
import {
  decodeOpenedSharedPlan,
  decodePlanShareStatus,
  decodeSharedPlanEntries,
  decodeSharedPlanSavedAt,
} from '@shared/share/PlanShareCodec';
import type { CloudGateway } from './CloudGateway';
import { CloudRequestError, toCloudRequestError } from './CloudRequestError';
import { CloudRpc } from './CloudRpc';

/** 공유 상태 바꾸기 요청 */
export interface PlanShareChange {
  isViewEnabled: boolean;
  isEditEnabled: boolean;
  /** 수정 링크 새로 만들기 (기존 편집자 모두 해제) */
  shouldRotateEdit: boolean;
}

/** 게이트웨이 실패를 분류된 CloudRequestError로 바꿔 그대로 reject 한다 */
const callRpc = async (
  gateway: CloudGateway,
  name: CloudRpc,
  args: Record<string, unknown>,
): Promise<unknown> => {
  try {
    return await gateway.callRpc(name, args);
  } catch (error) {
    throw toCloudRequestError(error);
  }
};

/** 형식이 깨진 응답은 UNKNOWN 오류 (호출한 쪽의 문구로 안내) */
const requireDecoded = <T>(value: T | null): T => {
  if (value === null) {
    throw new CloudRequestError(CloudErrorKind.UNKNOWN);
  }

  return value;
};

/**
 * 계획 공유 저장소 (F31, 0005_PlanShares.sql). 테이블은 직접 읽지 않고 security definer rpc로만 부른다.
 * - 링크 열기는 로그인하지 않아도(anon) 부를 수 있다. 나머지는 로그인한 계정만 (서버가 강제한다).
 * - 응답은 형식 검증 후 쓰고, 계획 data는 validateRoutePlan으로 검증·정규화한다(PlanShareCodec).
 * - 실패는 분류된 CloudRequestError로 reject 한다 (구독 필요 = SUBSCRIPTION_REQUIRED, 권한 없음 = SHARE_FORBIDDEN).
 *   토큰은 오류·로그에 넣지 않는다.
 */
export class PlanShareRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  /** 내 계획의 공유 상태 (공유가 없으면 둘 다 null·편집자 0명) */
  getStatus = async (planId: string): Promise<PlanShareStatus> => {
    const data = await callRpc(this.gateway, CloudRpc.GET_PLAN_SHARE, { p_plan_id: planId });

    return requireDecoded(decodePlanShareStatus(data));
  };

  /** 공유 상태를 바꾸고 바뀐 상태를 돌려준다 */
  setStatus = async (planId: string, change: PlanShareChange): Promise<PlanShareStatus> => {
    const data = await callRpc(this.gateway, CloudRpc.SET_PLAN_SHARE, {
      p_plan_id: planId,
      p_view: change.isViewEnabled,
      p_edit: change.isEditEnabled,
      p_rotate_edit: change.shouldRotateEdit,
    });

    return requireDecoded(decodePlanShareStatus(data));
  };

  /**
   * 링크로 연다. 없는 링크·꺼진 링크·검증을 통과하지 못한 계획이면 null.
   * shouldJoin이면 수정 링크의 편집자로 등록한다("수정 참여" — 링크를 연 것만으로는 등록하지 않는다)
   */
  open = async (token: string, shouldJoin = false): Promise<OpenedSharedPlan | null> => {
    const data = await callRpc(this.gateway, CloudRpc.OPEN_SHARED_PLAN, {
      p_token: token,
      p_join: shouldJoin,
    });

    return decodeOpenedSharedPlan(data);
  };

  /** plan은 validateRoutePlan으로 검증된 계획. 서버가 id를 원래 계획 id로 덮어쓴다. 새 updated_at을 돌려준다 */
  save = async (token: string, plan: RoutePlan): Promise<string> => {
    const data = await callRpc(this.gateway, CloudRpc.SAVE_SHARED_PLAN, { p_token: token, p_data: plan });

    return requireDecoded(decodeSharedPlanSavedAt(data));
  };

  /** 내가 편집자인 공유 요약 (최근 수정순, 깨진 행은 버린다) */
  listShared = async (): Promise<SharedPlanEntry[]> => {
    const data = await callRpc(this.gateway, CloudRpc.LIST_SHARED_PLANS, {});

    return requireDecoded(decodeSharedPlanEntries(data));
  };

  /** 편집자에서 나간다 (이미 나갔거나 없는 링크여도 성공) */
  leave = async (token: string): Promise<void> => {
    await callRpc(this.gateway, CloudRpc.LEAVE_SHARED_PLAN, { p_token: token });
  };
}
