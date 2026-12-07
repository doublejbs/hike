import { useMemo, useRef, useState } from 'react';
import { showToast } from '@renderer/state/ToastStore';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { runGpxExport } from '@mobile/util/MobileGpxExport';
import { summarizePlanDetail } from '@mobile/util/MobilePlanDetail';

/**
 * 계획 상세: 통계 문구 (계획이 바뀔 때만 다시 계산한다)·지도 경로 키 (계획 id + 수정일 — 같으면 지도를 다시 맞추지 않는다)·
 * GPX 내보내기 (공유 시트가 열려 있는 동안 isExporting, 두 번 눌러도 한 번만 실행)
 */
export const useMobilePlanDetailState = (plan: RoutePlan) => {
  const summary = useMemo(() => summarizePlanDetail(plan), [plan]);
  const routeKey = `${plan.id}:${plan.updatedAt}`;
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

  return { summary, routeKey, isExporting, handleExportGpx };
};
