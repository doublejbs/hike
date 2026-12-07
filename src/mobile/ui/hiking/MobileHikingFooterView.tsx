import { formatThresholdOption } from '@mobile/util/HikingDisplay';

interface Props {
  thresholdMeters: number;
  onRequestEnd: () => void;
  onOpenThresholdSheet: () => void;
}

/** 산행 화면 맨 아래(정보 덩어리의 끝): 이탈 기준 설정 버튼, "산행 종료" 버튼 (홈 인디케이터 위) */
export const MobileHikingFooterView = ({ thresholdMeters, onRequestEnd, onOpenThresholdSheet }: Props) => (
  <footer className="m-hiking-footer">
    <button type="button" className="m-hiking-footer__button" onClick={onOpenThresholdSheet}>
      이탈 기준 {formatThresholdOption(thresholdMeters)}
    </button>
    <button
      type="button"
      className="m-hiking-footer__button m-hiking-footer__button--end"
      onClick={onRequestEnd}
    >
      산행 종료
    </button>
  </footer>
);
