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
 * 계획 상세 맨 아래(정보 덩어리의 끝, 홈 인디케이터 위): 위 줄은 "오프라인 저장"(F32 — 한 줄 전체),
 * 아래 줄은 이탈 기준 설정, "GPX 내보내기", "제보"(F22)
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
  <footer className="m-hiking-footer">
    <button
      type="button"
      className={`m-hiking-footer__button m-hiking-footer__button--wide m-hiking-footer__button--pack-${offlinePackButton.kind}`}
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
      {isExporting ? '내보내는 중…' : 'GPX 내보내기'}
    </button>
    {isReportEnabled ? (
      <button type="button" className="m-hiking-footer__button" onClick={onStartReport}>
        제보
      </button>
    ) : null}
  </footer>
);
