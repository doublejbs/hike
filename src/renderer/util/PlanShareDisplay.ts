import { PLAN_SHARE_EDITOR_LIMIT } from '@shared/share/PlanShareCodec';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import { PlanSaveTarget } from '@renderer/model/PlanSaveTarget';
import { PlanShareAvailability } from '@renderer/model/PlanShareAvailability';
import { PlanShareBannerKind } from '@renderer/model/PlanShareBannerKind';
import type { CurrentPlanShare } from '@renderer/state/PlanShareStore';

/** 링크를 열지 못했을 때 (없는 링크·꺼진 링크·형식이 틀린 토큰·검증 실패 모두 같은 문구) */
export const PLAN_SHARE_OPEN_FAILED_MESSAGE = '공유 링크를 열 수 없습니다. 링크가 꺼졌거나 잘못됐습니다.';
export const PLAN_SHARE_STATUS_FAILED_MESSAGE = '공유 상태를 불러오지 못했습니다.';
export const PLAN_SHARE_UPDATE_FAILED_MESSAGE = '공유 링크를 바꾸지 못했습니다.';
export const PLAN_SHARE_SAVE_FAILED_MESSAGE = '공유 계획을 저장하지 못했습니다.';
export const PLAN_SHARE_LIST_FAILED_MESSAGE = '공유받은 계획 목록을 불러오지 못했습니다.';
export const PLAN_SHARE_LEAVE_FAILED_MESSAGE = '공유 계획에서 나가지 못했습니다.';
export const PLAN_SHARE_COPY_FAILED_MESSAGE = '링크를 복사하지 못했습니다. 주소를 직접 선택해 복사해 주세요.';
export const PLAN_SHARE_COPIED_MESSAGE = '링크를 복사했습니다.';
export const PLAN_SHARE_UNSAVED_MESSAGE = '먼저 계획을 저장해 주세요. 저장한 계획만 공유할 수 있습니다.';
export const PLAN_SHARE_NO_SITE_MESSAGE =
  '공유 링크를 만들 웹 주소가 설정되지 않았습니다. 웹 버전에서 공유해 주세요.';
/** 링크 창 안내 */
export const PLAN_SHARE_NOTICE =
  '링크를 아는 사람은 누구나 볼 수 있습니다. 수정 링크는 믿는 사람에게만 보내세요.';
/** 앱을 쓰는 중 주소의 공유 링크가 바뀌었는데 작성 중인 경로가 있을 때 */
export const PLAN_SHARE_REPLACE_CONFIRM_MESSAGE =
  '공유받은 계획을 열면 지금 작성 중인 경로가 사라집니다. 열까요?';
export const PLAN_SHARE_JOIN_FAILED_MESSAGE = '수정 참여를 하지 못했습니다.';
export const PLAN_SHARE_SHARE_OFF_FAILED_MESSAGE = '공유를 끄지 못했습니다.';
/** 손상된 계획 묶음 안내 */
export const CORRUPTED_PLANS_NOTICE = '내용을 읽을 수 없는 계획입니다. 삭제하거나 공유를 끌 수 있습니다.';
export const PLAN_SHARE_ROTATE_CONFIRM_MESSAGE =
  '수정 링크를 새로 만들면 지금 수정 링크는 더 이상 열리지 않고 기존 편집자가 모두 해제됩니다.';

/** 배너 문구 */
export interface PlanShareBannerText {
  title: string;
  description: string;
}

export const PLAN_SHARE_BANNER_TEXTS: Record<PlanShareBannerKind, PlanShareBannerText> = {
  [PlanShareBannerKind.VIEW_ONLY]: {
    title: '공유받은 계획 · 읽기 전용',
    description:
      '경로를 바꿔 보거나 분석해도 공유 계획에는 반영되지 않습니다. 저장하면 내 계획으로 복사합니다.',
  },
  [PlanShareBannerKind.LOGIN_TO_EDIT]: {
    title: '공유받은 계획 · 읽기 전용',
    description: '로그인하면 이 계획을 수정할 수 있습니다',
  },
  [PlanShareBannerKind.CAN_JOIN]: {
    title: '공유받은 계획 · 읽기 전용',
    description: '이 계획을 함께 수정할 수 있습니다',
  },
  [PlanShareBannerKind.EDITOR_FULL]: {
    title: '공유받은 계획 · 읽기 전용',
    description: `편집자가 가득 찼습니다(${PLAN_SHARE_EDITOR_LIMIT}명). 읽기 전용으로 엽니다.`,
  },
  [PlanShareBannerKind.EDITABLE]: {
    title: '공유받은 계획 · 수정 가능',
    description: '저장하면 모두에게 반영됩니다(나중 저장이 덮어씁니다)',
  },
};

/**
 * 저장이 어디에 쓰는지: 공유받은 계획이 아니거나 주인이면 평소 저장, 수정 가능이면 공유 저장, 그 밖(읽기 전용)은 내 계획으로 복사.
 * 공유받은 계획은 내 계획 저장소에 그 계획의 id로 쓰지 않는다.
 */
export const resolvePlanSaveTarget = (share: CurrentPlanShare | null): PlanSaveTarget => {
  if (!share || share.isOwner) {
    return PlanSaveTarget.OWN;
  }

  return share.role === PlanShareRole.EDIT ? PlanSaveTarget.SHARED : PlanSaveTarget.COPY;
};

/** 공유받은 계획 배너 종류. 공유받은 계획이 아니거나 주인이면 null (배너 없음) */
export const resolvePlanShareBanner = (share: CurrentPlanShare | null): PlanShareBannerKind | null => {
  if (!share || share.isOwner) {
    return null;
  }

  if (share.role === PlanShareRole.EDIT) {
    return PlanShareBannerKind.EDITABLE;
  }

  if (share.needsLogin) {
    return PlanShareBannerKind.LOGIN_TO_EDIT;
  }

  if (share.canJoin) {
    return PlanShareBannerKind.CAN_JOIN;
  }

  return share.isEditorFull ? PlanShareBannerKind.EDITOR_FULL : PlanShareBannerKind.VIEW_ONLY;
};

interface PlanShareAvailabilityInput {
  isSignedIn: boolean;
  /** 지금 경로에 연결된 계획 id (저장 전·공유받은 계획이면 null) */
  planId: string | null;
  /** 내 저장 계획 목록의 id */
  savedPlanIds: readonly string[];
}

/** 지금 경로로 공유 링크 창을 열 수 있는지: 비로그인 → 로그인 안내, 내 저장 계획이 아님 → 저장 안내 */
export const resolvePlanShareAvailability = ({
  isSignedIn,
  planId,
  savedPlanIds,
}: PlanShareAvailabilityInput): PlanShareAvailability => {
  if (!isSignedIn) {
    return PlanShareAvailability.SIGNED_OUT;
  }

  if (planId === null || !savedPlanIds.includes(planId)) {
    return PlanShareAvailability.UNSAVED;
  }

  return PlanShareAvailability.READY;
};

/** 공유받은 목록의 계획 이름 (서버 요약에 없으면 대체 문구) */
export const formatSharedPlanName = (planName: string | null): string => planName || '이름 없는 계획';

/** 공유받은 목록의 산 이름 (서버 요약에 없으면 대체 문구) */
export const formatSharedPlanMountain = (mountainName: string | null): string =>
  mountainName || '산 정보 없음';

/** "손상된 계획 N개" */
export const formatCorruptedPlanCount = (count: number): string => `손상된 계획 ${count}개`;

/** 손상된 계획 한 줄 이름 (id 앞 8자) */
export const formatCorruptedPlanLabel = (planId: string): string =>
  `읽을 수 없는 계획 (${planId.slice(0, 8)})`;

/** "편집자 N명" */
export const formatEditorCount = (count: number): string => `편집자 ${count}명`;
