import { ToastLevel } from '@renderer/model/ToastLevel';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { GpxExportOutcome } from '@mobile/model/GpxExportOutcome';

export const GPX_EXPORT_SUCCESS_MESSAGE = 'GPX를 내보냈습니다.';
export const GPX_EXPORT_FAILURE_MESSAGE = 'GPX를 내보내지 못했습니다.';

/** 내보내기 결과 알림 (토스트) */
export interface GpxExportNotice {
  message: string;
  level: ToastLevel;
}

interface RunGpxExportOptions {
  plan: RoutePlan;
  /** HikeApi.exportGpx — 공유하면 파일 이름, 취소하면 null */
  exportGpx: (plan: RoutePlan) => Promise<string | null>;
  /** 진행 중 표시 (훅의 ref) — 두 번 눌러도 한 번만 실행한다 */
  inFlight: { current: boolean };
  notify: (notice: GpxExportNotice) => void;
  onRunningChange: (isRunning: boolean) => void;
}

/** 계획 상세 "GPX 내보내기" 한 번: 공유 완료 → 완료 알림, 취소 → 알림 없음, 실패 → 오류 알림 */
export const runGpxExport = async ({
  plan,
  exportGpx,
  inFlight,
  notify,
  onRunningChange,
}: RunGpxExportOptions): Promise<GpxExportOutcome> => {
  if (inFlight.current) {
    return GpxExportOutcome.SKIPPED;
  }

  inFlight.current = true;
  onRunningChange(true);

  try {
    const fileName = await exportGpx(plan);

    if (fileName === null) {
      return GpxExportOutcome.CANCELLED;
    }

    notify({ message: GPX_EXPORT_SUCCESS_MESSAGE, level: ToastLevel.SUCCESS });

    return GpxExportOutcome.SHARED;
  } catch (error) {
    notify({ message: toErrorMessage(error, GPX_EXPORT_FAILURE_MESSAGE), level: ToastLevel.DANGER });

    return GpxExportOutcome.FAILED;
  } finally {
    inFlight.current = false;
    onRunningChange(false);
  }
};
