import type { HikingProgressCardText } from '@mobile/util/HikingDisplay';

interface Props {
  card: HikingProgressCardText;
}

/** 상단 진행 카드: 진행률·막대, 남은 거리·오르막, 도착 예상, 일몰까지(또는 일몰 경고). 위치 전이면 상태 문구만 */
export const MobileHikingProgressCardView = ({ card }: Props) => {
  if (card.isLocating) {
    return (
      <section className="m-hiking-card m-hiking-card--status" aria-live="polite">
        <p className="m-hiking-card__status">{card.statusText}</p>
      </section>
    );
  }

  return (
    <section className="m-hiking-card" aria-label="진행 상황">
      <div className="m-hiking-card__head">
        <span className="m-hiking-card__label">진행률</span>
        <span className="m-hiking-card__percent num">{card.percentText}</span>
      </div>
      <div
        className="m-hiking-card__bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={card.barPercent}
        aria-label="경로 진행률"
      >
        <div className="m-hiking-card__bar-fill" style={{ width: `${card.barPercent}%` }} />
      </div>
      <dl className="m-hiking-card__stats">
        <div className="m-hiking-card__stat">
          <dt className="m-hiking-card__label">남은 거리</dt>
          <dd className="m-hiking-card__value num">{card.remainingDistanceText}</dd>
        </div>
        <div className="m-hiking-card__stat">
          <dt className="m-hiking-card__label">남은 오르막</dt>
          <dd className="m-hiking-card__value num">{card.remainingAscentText}</dd>
        </div>
        <div className="m-hiking-card__stat">
          <dt className="m-hiking-card__label">도착 예상</dt>
          <dd className="m-hiking-card__value num">{card.arrivalText}</dd>
        </div>
        <div className="m-hiking-card__stat">
          <dt className={`m-hiking-card__label${card.isSunsetAlert ? ' m-hiking-card__label--alert' : ''}`}>
            {card.sunsetLabel}
          </dt>
          <dd
            className={`m-hiking-card__value num${card.isSunsetAlert ? ' m-hiking-card__value--alert' : ''}`}
          >
            {card.sunsetText}
          </dd>
        </div>
      </dl>
    </section>
  );
};
