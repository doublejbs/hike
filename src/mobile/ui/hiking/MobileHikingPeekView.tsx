import type { HikingProgressCardText } from '@mobile/util/HikingDisplay';
import type { PlanDetailSummary } from '@mobile/util/MobilePlanDetail';

interface Props {
  /** 위치를 받았으면 진행 카드 문구, 아니면 null (계획 요약을 보인다) */
  card: HikingProgressCardText | null;
  summary: PlanDetailSummary;
  /** "위치를 찾는 중…" 같은 상태 문구 */
  statusText: string | null;
}

interface PeekStat {
  label: string;
  value: string;
  isAlert?: boolean;
}

/**
 * 접힌 시트의 핵심 한 줄 (docs/MobileSpec.md 14.2): 진행 중이면 진행률·얇은 막대와 남은 거리·도착 예상·일몰,
 * 위치 전이면 상태 문구와 거리·예상 시간·누적 상승
 */
export const MobileHikingPeekView = ({ card, summary, statusText }: Props) => {
  const stats: PeekStat[] =
    card !== null
      ? [
          { label: '남은 거리', value: card.remainingDistanceText },
          { label: '도착 예상', value: card.arrivalText },
          { label: card.sunsetLabel, value: card.sunsetText, isAlert: card.isSunsetAlert },
        ]
      : [
          { label: '거리', value: summary.distanceText },
          { label: '예상 시간', value: summary.durationText },
          { label: '누적 상승', value: summary.ascentText },
        ];

  return (
    <div className="m-hiking-peek">
      {card !== null ? (
        <div className="m-hiking-peek__progress">
          <span className="m-hiking-peek__percent num">{card.percentText}</span>
          <div className="m-hiking-peek__bar" aria-hidden="true">
            <div className="m-hiking-peek__bar-fill" style={{ width: `${card.barPercent}%` }} />
          </div>
        </div>
      ) : (
        statusText !== null && (
          <p className="m-hiking-peek__status" aria-live="polite">
            {statusText}
          </p>
        )
      )}
      <dl className="m-hiking-peek__stats">
        {stats.map((stat) => (
          <div key={stat.label} className="m-hiking-peek__stat">
            <dt className={`m-hiking-peek__label${stat.isAlert ? ' m-hiking-peek__label--alert' : ''}`}>
              {stat.label}
            </dt>
            <dd className={`m-hiking-peek__value num${stat.isAlert ? ' m-hiking-peek__value--alert' : ''}`}>
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
};
