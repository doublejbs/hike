import { formatThresholdOption } from '@mobile/util/HikingDisplay';

interface Props {
  thresholdMeters: number;
  /** GPX 공유 시트가 열려 있는 동안 true — 버튼을 비활성화한다 */
  isExporting: boolean;
  onOpenThresholdSheet: () => void;
  onExportGpx: () => void;
  /** 현장 제보 버튼을 보일지 (서버 설정이 없으면 숨김 — F22) */
  isReportEnabled: boolean;
  onStartReport: () => void;
}

/** 계획 상세 맨 아래(정보 덩어리의 끝): 이탈 기준 설정 버튼, "GPX 내보내기" 버튼, "제보" 버튼(F22) (홈 인디케이터 위) */
export const MobileHikingFooterView = ({
  thresholdMeters,
  isExporting,
  onOpenThresholdSheet,
  onExportGpx,
  isReportEnabled,
  onStartReport,
}: Props) => (
  <footer className="m-hiking-footer">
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
