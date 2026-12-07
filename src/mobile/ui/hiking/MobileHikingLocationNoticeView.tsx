interface Props {
  message: string;
  /** 다시 시도 버튼 (권한 거부·대략 위치만·감시 실패일 때만) */
  onRetry: (() => void) | null;
}

/** 위치 권한 거부·대략 위치·위치 오류·약한 신호 안내 (지도·경로는 그대로 보인다) */
export const MobileHikingLocationNoticeView = ({ message, onRetry }: Props) => (
  <section className="m-hiking-notice" role="status" aria-live="polite">
    <p className="m-hiking-notice__text">{message}</p>
    {onRetry !== null && (
      <button type="button" className="btn m-hiking-notice__retry" onClick={onRetry}>
        다시 시도
      </button>
    )}
  </section>
);
