import { create } from 'zustand';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { FieldReport } from '@shared/report/FieldReport';
import type { FieldReportKind } from '@shared/report/FieldReportKind';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { LoadState } from '@renderer/model/LoadState';

/** 작성 중인 제보 (검증 전) */
export interface FieldReportComposeDraft {
  point: GeoPoint | null;
  /** 위치의 DEM 고도 (m) — 샘플링이 끝나기 전·실패면 null */
  elevation: number | null;
  kind: FieldReportKind | null;
  note: string;
}

interface FieldReportState {
  /** 지금 지도 경계 상자의 제보 (최신순) */
  reports: FieldReport[];
  loadState: LoadState;
  /** 모바일 상세 시트에 띄운 제보 id (데스크탑은 SelectionStore의 객체 선택을 쓴다) */
  selectedId: string | null;
  step: FieldReportComposeStep;
  draft: FieldReportComposeDraft;
  /** 작성 창에 보일 검증·전송 실패 안내 */
  draftError: string | null;
  /** 제출 중 (버튼 잠금 — 연속 제출 방지) */
  isSubmitting: boolean;
  /** 지우는 중인 제보 id */
  deletingIds: string[];
  setReports: (reports: FieldReport[], loadState: LoadState) => void;
  setLoadState: (loadState: LoadState) => void;
  /** 새로 쓴 제보를 맨 앞에 넣는다 (같은 id는 바꾼다) */
  addReport: (report: FieldReport) => void;
  removeReport: (id: string) => void;
  /** 모든 제보를 "내 제보 아님"으로 (로그아웃·계정 전환) */
  clearMine: () => void;
  selectReport: (id: string | null) => void;
  /** 위치 고르기 시작 (작성 중이던 종류·메모는 유지한다) */
  startPicking: () => void;
  /** 위치 고르기를 그만두고 작성 창으로 돌아간다 (정한 위치가 없으면 작성을 끝낸다) */
  resumeEditing: () => void;
  /** 위치를 정하고 작성 창을 연다 (고도는 새로 샘플링한다) */
  openEditing: (point: GeoPoint) => void;
  setDraftElevation: (point: GeoPoint, elevation: number | null) => void;
  setDraftKind: (kind: FieldReportKind) => void;
  setDraftNote: (note: string) => void;
  setDraftError: (message: string | null) => void;
  setSubmitting: (isSubmitting: boolean) => void;
  setDeleting: (id: string, isDeleting: boolean) => void;
  /** 작성을 끝낸다 (초안을 비운다) */
  closeCompose: () => void;
  /**
   * 맨 위 제보 창 하나를 닫는다 (모바일 뒤로 버튼): 위치 고르기 → 작성 창으로(위치가 없으면 끝), 작성 창 → 끝(제출 중이면 그대로),
   * 그 밖에 제보 시트가 열려 있으면 닫는다
   */
  closeTopLayer: () => void;
}

/** 작성(위치 고르기·작성 창)이나 제보 시트가 열려 있는지 */
export const hasOpenFieldReportLayer = (state: Pick<FieldReportState, 'step' | 'selectedId'>): boolean =>
  state.step !== FieldReportComposeStep.NONE || state.selectedId !== null;

const createEmptyDraft = (): FieldReportComposeDraft => ({ point: null, elevation: null, kind: null, note: '' });

export const useFieldReportStore = create<FieldReportState>()((set, get) => ({
  reports: [],
  loadState: LoadState.IDLE,
  selectedId: null,
  step: FieldReportComposeStep.NONE,
  draft: createEmptyDraft(),
  draftError: null,
  isSubmitting: false,
  deletingIds: [],
  setReports: (reports, loadState) => set({ reports, loadState }),
  setLoadState: (loadState) => set({ loadState }),
  addReport: (report) =>
    set({ reports: [report, ...get().reports.filter((candidate) => candidate.id !== report.id)] }),
  removeReport: (id) => {
    const { reports, selectedId } = get();

    set({
      reports: reports.filter((report) => report.id !== id),
      selectedId: selectedId === id ? null : selectedId,
    });
  },
  clearMine: () => {
    const { reports } = get();

    if (reports.some((report) => report.isMine)) {
      set({ reports: reports.map((report) => (report.isMine ? { ...report, isMine: false } : report)) });
    }
  },
  selectReport: (selectedId) => set({ selectedId }),
  startPicking: () => set({ step: FieldReportComposeStep.PICKING, draftError: null, selectedId: null }),
  resumeEditing: () => {
    if (get().draft.point === null) {
      get().closeCompose();

      return;
    }

    set({ step: FieldReportComposeStep.EDITING });
  },
  openEditing: (point) =>
    set({
      step: FieldReportComposeStep.EDITING,
      draft: { ...get().draft, point, elevation: null },
      draftError: null,
      selectedId: null,
    }),
  setDraftElevation: (point, elevation) => {
    const { draft } = get();

    // 그 사이 위치를 다시 골랐으면 늦게 온 고도를 버린다
    if (draft.point === point) {
      set({ draft: { ...draft, elevation } });
    }
  },
  setDraftKind: (kind) => set({ draft: { ...get().draft, kind }, draftError: null }),
  setDraftNote: (note) => set({ draft: { ...get().draft, note }, draftError: null }),
  setDraftError: (draftError) => set({ draftError }),
  setSubmitting: (isSubmitting) => set({ isSubmitting }),
  setDeleting: (id, isDeleting) => {
    const rest = get().deletingIds.filter((candidate) => candidate !== id);

    set({ deletingIds: isDeleting ? [...rest, id] : rest });
  },
  closeCompose: () =>
    set({ step: FieldReportComposeStep.NONE, draft: createEmptyDraft(), draftError: null, isSubmitting: false }),
  closeTopLayer: () => {
    const { step, isSubmitting, selectedId } = get();

    if (step === FieldReportComposeStep.PICKING) {
      get().resumeEditing();

      return;
    }

    if (step === FieldReportComposeStep.EDITING) {
      if (!isSubmitting) {
        get().closeCompose();
      }

      return;
    }

    if (selectedId !== null) {
      set({ selectedId: null });
    }
  },
}));
