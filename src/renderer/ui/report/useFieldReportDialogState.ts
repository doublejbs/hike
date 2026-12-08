import type { MouseEvent } from 'react';
import { useEffect, useRef } from 'react';
import { FIELD_REPORT_TTL_DAYS } from '@shared/report/FieldReportRules';
import { LayerId } from '@renderer/model/LayerId';
import { fieldReportService } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useDialogFocus } from '@renderer/ui/billing/useDialogFocus';
import { useFieldReportComposeState } from './useFieldReportComposeState';

/** 제보에 성공했는데 현장 제보 레이어가 꺼져 있으면 켠다 ("30일 동안 표시됩니다" 안내가 맞도록 — 데스크탑·웹만, 모바일은 늘 켬) */
const showFieldReportLayer = (): void => {
  const layers = useLayerStore.getState();

  if (!layers.visibility[LayerId.FIELD_REPORTS]) {
    layers.toggleLayer(LayerId.FIELD_REPORTS);
  }
};

/**
 * 데스크탑·웹 작성 모달: 작성 상태 + 포커스(열리면 메모 칸, Tab 가두기, Esc 취소 — 제출 중 제외)·배경 클릭 취소.
 * 가상 등산이 시작되면 제보 모드·작성 창을 닫는다(툴바가 내려가 취소할 길이 없어지므로). 제출 중이면 결과를 기다린다.
 */
export const useFieldReportDialogState = () => {
  const compose = useFieldReportComposeState();
  const isFlying = useFlythroughStore((state) => state.isActive);
  const dialogRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isFlying && !useFieldReportStore.getState().isSubmitting) {
      fieldReportService.cancelCompose();
    }
  }, [isFlying]);

  useDialogFocus(compose.isOpen, dialogRef, noteRef, compose.handleCancel, !compose.isSubmitting);

  const handleSubmit = async () => {
    if (await fieldReportService.submitDraft()) {
      showFieldReportLayer();
    }
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      compose.handleCancel();
    }
  };

  return {
    ...compose,
    dialogRef,
    noteRef,
    visibilityNotice: `작성자는 공개되지 않습니다. ${FIELD_REPORT_TTL_DAYS}일 동안 누구나 지도에서 볼 수 있습니다.`,
    handleSubmit: () => {
      void handleSubmit();
    },
    handleBackdropMouseDown,
  };
};
