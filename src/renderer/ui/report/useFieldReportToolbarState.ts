import { useEffect } from 'react';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { fieldReportService, isFieldReportEnabled } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { isTypingTarget } from '@renderer/util/TypingTarget';

/**
 * 지도 툴바 "제보" 버튼 (F22, 데스크탑·웹): 누르면 제보 모드(로그인·연결 확인 뒤), 다시 누르거나 Esc면 취소.
 * 서버 설정이 없으면 버튼을 숨긴다. 작성 창의 Esc는 대화상자가 처리한다. 입력 칸에서 누른 Esc·이미 처리된 Esc는 무시한다.
 */
export const useFieldReportToolbarState = () => {
  const isPicking = useFieldReportStore((state) => state.step === FieldReportComposeStep.PICKING);

  useEffect(() => {
    if (!isPicking) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // 입력 칸(검색 등)에서 누른 Esc·이미 처리한 Esc는 그 요소에 맡긴다
      if (event.key !== 'Escape' || event.defaultPrevented || isTypingTarget(event.target)) {
        return;
      }

      event.preventDefault();
      fieldReportService.cancelCompose();
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPicking]);

  const handleToggleReporting = () => {
    if (isPicking) {
      fieldReportService.cancelCompose();

      return;
    }

    fieldReportService.startPicking();
  };

  return { isEnabled: isFieldReportEnabled(), isPicking, handleToggleReporting };
};
