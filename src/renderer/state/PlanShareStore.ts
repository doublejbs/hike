import { create } from 'zustand';
import type { PlanShareStatus, SharedPlanEntry } from '@shared/share/PlanShareCodec';
import type { PlanShareRole } from '@shared/share/PlanShareRole';
import { LoadState } from '@renderer/model/LoadState';

/** 지금 지도에 연 계획이 링크로 공유받은 것일 때의 상태 (F31) */
export interface CurrentPlanShare {
  /** 연 링크의 토큰 (주소에서는 지우고 메모리에만 둔다) */
  token: string;
  role: PlanShareRole;
  /** 수정 링크인데 로그인하지 않아 읽기 전용 */
  needsLogin: boolean;
  /** 편집자가 가득 차 읽기 전용 */
  isEditorFull: boolean;
  /** 주인이 자기 링크를 열었는지 (주인이면 평소 저장) */
  isOwner: boolean;
  /** 수정 링크 + 로그인했지만 아직 편집자가 아님 ("수정 참여"로 등록할 수 있다) */
  canJoin: boolean;
  /** 공유 계획의 id — 내 계획 저장소에 이 id로 쓰지 않는다 */
  planId: string;
  /** 서버의 마지막 수정 시각 */
  updatedAt: string;
}

/** 공유 링크 만들기 창의 대상 (내 저장된 계획) */
export interface PlanShareDialogTarget {
  planId: string;
  planName: string;
}

interface PlanShareState {
  current: CurrentPlanShare | null;
  /** 내가 편집자인 공유 (로그인 때만) */
  received: SharedPlanEntry[];
  receivedState: LoadState;
  /** 공유 링크 창 대상. 닫혀 있으면 null */
  dialogTarget: PlanShareDialogTarget | null;
  /** 창에 보이는 공유 상태 (읽기 전이면 null) */
  dialogStatus: PlanShareStatus | null;
  dialogLoadState: LoadState;
  /** 켜기·끄기·새로 만들기 요청 중 (버튼 잠금) */
  isDialogUpdating: boolean;
  setCurrent: (current: CurrentPlanShare | null) => void;
  /** 지금 공유 상태의 일부를 바꾼다 (같은 토큰일 때만) */
  updateCurrent: (token: string, patch: Partial<Omit<CurrentPlanShare, 'token'>>) => void;
  clearCurrent: () => void;
  setReceived: (received: SharedPlanEntry[], state: LoadState) => void;
  setReceivedState: (state: LoadState) => void;
  removeReceived: (token: string) => void;
  openDialog: (target: PlanShareDialogTarget) => void;
  setDialogStatus: (status: PlanShareStatus | null, state: LoadState) => void;
  setDialogUpdating: (isUpdating: boolean) => void;
  closeDialog: () => void;
  /** 로그아웃·계정 전환 */
  reset: () => void;
}

const CLOSED_DIALOG = {
  dialogTarget: null,
  dialogStatus: null,
  dialogLoadState: LoadState.IDLE,
  isDialogUpdating: false,
};

export const usePlanShareStore = create<PlanShareState>()((set, get) => ({
  current: null,
  received: [],
  receivedState: LoadState.IDLE,
  ...CLOSED_DIALOG,
  setCurrent: (current) => set({ current }),
  updateCurrent: (token, patch) => {
    const { current } = get();

    if (current?.token !== token) {
      return;
    }

    set({ current: { ...current, ...patch } });
  },
  clearCurrent: () => {
    if (get().current !== null) {
      set({ current: null });
    }
  },
  setReceived: (received, receivedState) => set({ received, receivedState }),
  setReceivedState: (receivedState) => set({ receivedState }),
  removeReceived: (token) => set({ received: get().received.filter((entry) => entry.editToken !== token) }),
  openDialog: (dialogTarget) => set({ ...CLOSED_DIALOG, dialogTarget, dialogLoadState: LoadState.LOADING }),
  setDialogStatus: (dialogStatus, dialogLoadState) => set({ dialogStatus, dialogLoadState }),
  setDialogUpdating: (isDialogUpdating) => set({ isDialogUpdating }),
  closeDialog: () => set(CLOSED_DIALOG),
  reset: () => set({ current: null, received: [], receivedState: LoadState.IDLE, ...CLOSED_DIALOG }),
}));
