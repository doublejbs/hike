import { formatThresholdOption } from '@mobile/util/HikingDisplay';
import type { OfflinePackButton } from '@mobile/util/OfflinePackDisplay';

interface Props {
  thresholdMeters: number;
  /** GPX 공유 시트가 열려 있는 동안 true — 버튼을 비활성화한다 */
  isExporting: boolean;
  onOpenThresholdSheet: () => void;
  onExportGpx: () => void;
  /** 현장 제보 버튼을 보일지 (서버 설정이 없으면 숨김 — F22) */
  isReportEnabled: boolean;
  onStartReport: () => void;
  /** 오프라인 저장 버튼 상태 (F32) */
  offlinePackButton: OfflinePackButton;
  onPressOfflinePack: () => void;
}

/**
 * 하단 시트의 버튼 줄 (docs/MobileSpec.md 14.2): "오프라인 저장"(F32), 이탈 기준 설정, "GPX 내보내기", "제보"(F22)를
 * 한 줄에 둔다. 화면이 좁으면 옆으로 밀어 본다
 */
export const MobileHikingFooterView = ({
  thresholdMeters,
  isExporting,
  onOpenThresholdSheet,
  onExportGpx,
  isReportEnabled,
  onStartReport,
  offlinePackButton,
  onPressOfflinePack,
}: Props) => (
  <div className="m-hiking-footer" role="group" aria-label="계획 도구">
    <button
      type="button"
      className={`m-hiking-footer__button m-hiking-footer__button--pack-${offlinePackButton.kind}`}
      onClick={onPressOfflinePack}
      disabled={offlinePackButton.isDisabled}
      aria-label={offlinePackButton.ariaLabel}
    >
      {offlinePackButton.label}
    </button>
    <button type="button" className="m-hiking-footer__button" onClick={onOpenThresholdSheet}>
      이탈 기준 {formatThresholdOption(thresholdMeters)}
    </button>
    <button type="button" className="m-hiking-footer__button" onClick={onExportGpx} disabled={isExporting}>
      {isExporting ? '내보내는 중…' : 'GPX'}
    </button>
    {isReportEnabled ? (
      <button type="button" className="m-hiking-footer__button" onClick={onStartReport}>
        제보
      </button>
    ) : null}
  </div>
);
