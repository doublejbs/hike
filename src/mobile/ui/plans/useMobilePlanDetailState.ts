import { useMemo, useRef, useState } from 'react';
import { showToast } from '@renderer/state/ToastStore';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { runGpxExport } from '@mobile/util/MobileGpxExport';
import { summarizePlanDetail } from '@mobile/util/MobilePlanDetail';

/**
 * 계획 상세: 계획 요약 문구 (계획이 바뀔 때만 다시 계산한다)·
 * GPX 내보내기 (공유 시트가 열려 있는 동안 isExporting, 두 번 눌러도 한 번만 실행)
 */
export const useMobilePlanDetailState = (plan: RoutePlan) => {
  const summary = useMemo(() => summarizePlanDetail(plan), [plan]);
  const exportInFlight = useRef(false);
  const [isExporting, setIsExporting] = useState(false);

  const handleExportGpx = () => {
    void runGpxExport({
      plan,
      exportGpx: window.hike.exportGpx,
      inFlight: exportInFlight,
      notify: ({ message, level }) => showToast(message, level),
      onRunningChange: setIsExporting,
    });
  };

  return { summary, isExporting, handleExportGpx };
};
