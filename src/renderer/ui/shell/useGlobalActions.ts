import { useCallback, useEffect } from 'react';
import { PanelSection } from '@renderer/model/PanelSection';
import { exportCurrentGpx, importGpxRoute, saveCurrentPlan } from '@renderer/service/PlanService';
import { useUiStore } from '@renderer/state/UiStore';
import { commitFocusedInput } from '@renderer/util/FocusCommit';

export const SAVED_PLANS_SECTION_ID = 'saved-plans';

/** 타이틀바 전역 액션과 단축키(⌘/Ctrl+S 저장, ⌘/Ctrl+O 불러오기) */
export const useGlobalActions = () => {
  const handleSave = useCallback(() => {
    // 입력 중인 값(blur 때 반영)이 빠진 채 저장되지 않게 먼저 blur한다
    commitFocusedInput(document);
    void saveCurrentPlan();
  }, []);

  const handleOpenPlans = useCallback(() => {
    useUiStore.getState().setSectionOpen(PanelSection.PLANS, true);
    window.requestAnimationFrame(() => {
      const section = document.getElementById(SAVED_PLANS_SECTION_ID);

      section?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      section?.querySelector<HTMLElement>('button')?.focus();
    });
  }, []);

  const handleExportGpx = useCallback(() => {
    void exportCurrentGpx();
  }, []);

  const handleImportGpx = useCallback(() => {
    void importGpxRoute();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) {
        return;
      }

      if (event.key === 's') {
        event.preventDefault();
        handleSave();
      } else if (event.key === 'o') {
        event.preventDefault();
        handleOpenPlans();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleSave, handleOpenPlans]);

  return { handleSave, handleOpenPlans, handleExportGpx, handleImportGpx };
};
