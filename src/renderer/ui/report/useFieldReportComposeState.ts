import type { ChangeEvent, KeyboardEvent } from 'react';
import type { FieldReportKind } from '@shared/report/FieldReportKind';
import { FIELD_REPORT_KINDS, FIELD_REPORT_KIND_META } from '@shared/report/FieldReportKindMeta';
import {
  FIELD_REPORT_NOTE_MAX_LENGTH,
  countFieldReportNoteLength,
  normalizeFieldReportNote,
} from '@shared/report/FieldReportRules';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { fieldReportService } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { formatCoordinate, formatElevation } from '@renderer/util/Format';

/** 작성 창의 종류 버튼 하나 */
export interface FieldReportKindOption {
  kind: FieldReportKind;
  label: string;
  hint: string;
  color: string;
  glyph: string;
  isSelected: boolean;
  /** Tab으로 들어오는 버튼인지 (roving tabindex — 선택된 것, 없으면 첫 번째) */
  isTabStop: boolean;
}

/** 종류 radiogroup의 화살표 키 이동량 (Home·End는 따로) */
const KIND_ARROW_STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * 현장 제보 작성 창 상태 (F22 — 데스크탑·웹 모달과 모바일 시트 공용): 종류 버튼, 메모와 글자 수(정규화 뒤 코드 포인트),
 * 위치·고도 표시, 제출(중복 제출은 서비스가 막는다)·취소·위치 다시 고르기.
 */
export const useFieldReportComposeState = () => {
  const step = useFieldReportStore((state) => state.step);
  const draft = useFieldReportStore((state) => state.draft);
  const draftError = useFieldReportStore((state) => state.draftError);
  const isSubmitting = useFieldReportStore((state) => state.isSubmitting);
  const noteLength = countFieldReportNoteLength(normalizeFieldReportNote(draft.note));
  const isNoteTooLong = noteLength > FIELD_REPORT_NOTE_MAX_LENGTH;

  const tabStopKind = draft.kind ?? FIELD_REPORT_KINDS[0];
  const kindOptions: FieldReportKindOption[] = FIELD_REPORT_KINDS.map((kind) => ({
    kind,
    ...FIELD_REPORT_KIND_META[kind],
    isSelected: draft.kind === kind,
    isTabStop: tabStopKind === kind,
  }));

  const pointText = draft.point ? formatCoordinate(draft.point.lat, draft.point.lng) : '—';
  const elevationText = draft.elevation === null ? null : formatElevation(draft.elevation);

  const handleSelectKind = (kind: FieldReportKind) => {
    useFieldReportStore.getState().setDraftKind(kind);
  };

  /** radiogroup 키보드: 화살표로 이전·다음(끝에서 돈다), Home·End로 처음·끝 — 고른 버튼으로 포커스를 옮긴다 */
  const handleKindKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = FIELD_REPORT_KINDS.length;
    const arrowStep = KIND_ARROW_STEPS[event.key];
    let nextIndex: number | null = null;

    if (arrowStep !== undefined) {
      nextIndex = (index + arrowStep + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex === null) {
      return;
    }

    const nextKind = FIELD_REPORT_KINDS[nextIndex];

    if (nextKind === undefined) {
      return;
    }

    event.preventDefault();
    useFieldReportStore.getState().setDraftKind(nextKind);

    const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]');

    radios?.[nextIndex]?.focus();
  };

  const handleNoteChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    useFieldReportStore.getState().setDraftNote(event.target.value);
  };

  const handleSubmit = () => {
    void fieldReportService.submitDraft();
  };

  const handleCancel = () => {
    if (!useFieldReportStore.getState().isSubmitting) {
      fieldReportService.cancelCompose();
    }
  };

  /** 지도에서 위치 다시 고르기 (작성 중인 종류·메모는 유지) */
  const handlePickAgain = () => {
    if (!useFieldReportStore.getState().isSubmitting) {
      useFieldReportStore.getState().startPicking();
    }
  };

  return {
    isOpen: step === FieldReportComposeStep.EDITING,
    kindOptions,
    note: draft.note,
    noteLength,
    noteMaxLength: FIELD_REPORT_NOTE_MAX_LENGTH,
    isNoteTooLong,
    pointText,
    elevationText,
    draftError,
    isSubmitting,
    handleSelectKind,
    handleKindKeyDown,
    handleNoteChange,
    handleSubmit,
    handleCancel,
    handlePickAgain,
  };
};
