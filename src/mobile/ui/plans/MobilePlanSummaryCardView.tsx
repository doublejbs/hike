import type { PlanDetailSummary } from '@mobile/util/MobilePlanDetail';
import { MobileHikingElevationToggleView } from '@mobile/ui/hiking/MobileHikingElevationToggleView';

interface Props {
  summary: PlanDetailSummary;
  /** "위치를 찾는 중…" 같은 상태 문구. 위치 안내가 이미 알리면 null */
  statusText: string | null;
  /** 고도 그래프 펼침 여부 */
  isElevationChartOpen: boolean;
  /** 고도 그래프를 그릴 수 있으면(경로 2점 이상) true — 아니면 토글을 숨긴다 */
  hasElevationChart: boolean;
  onToggleElevationChart: () => void;
}

/**
 * 계획 요약 카드 (docs/MobileSpec.md 14.1): 위치를 아직 못 받았거나 권한이 없을 때 진행 카드 자리에 보인다.
 * 거리·예상 시간·누적 상승·누적 하강·출발·도착 예상(summarizePlanDetail 문구)과 상태 문구, 고도 그래프 토글
 */
export const MobilePlanSummaryCardView = ({
  summary,
  statusText,
  isElevationChartOpen,
  hasElevationChart,
  onToggleElevationChart,
}: Props) => (
  <section className="m-hiking-card" aria-label="계획 요약">
    {statusText !== null && (
      <p className="m-hiking-card__status" aria-live="polite">
        {statusText}
      </p>
    )}
    <dl className="m-hiking-card__stats m-hiking-card__stats--summary">
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">거리</dt>
        <dd className="m-hiking-card__value num">{summary.distanceText}</dd>
      </div>
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">예상 시간</dt>
        <dd className="m-hiking-card__value num">{summary.durationText}</dd>
      </div>
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">누적 상승</dt>
        <dd className="m-hiking-card__value num">{summary.ascentText}</dd>
      </div>
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">누적 하강</dt>
        <dd className="m-hiking-card__value num">{summary.descentText}</dd>
      </div>
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">출발</dt>
        <dd className="m-hiking-card__value m-hiking-card__value--compact num">{summary.departureText}</dd>
      </div>
      <div className="m-hiking-card__stat">
        <dt className="m-hiking-card__label">도착 예상</dt>
        <dd className="m-hiking-card__value m-hiking-card__value--compact num">{summary.arrivalText}</dd>
      </div>
    </dl>
    {hasElevationChart && (
      <MobileHikingElevationToggleView isOpen={isElevationChartOpen} onToggle={onToggleElevationChart} />
    )}
  </section>
);
