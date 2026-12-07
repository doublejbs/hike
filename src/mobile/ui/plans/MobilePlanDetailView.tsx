import type { RoutePlan } from '@shared/model/RoutePlan';
import { MobilePlanMapView } from './MobilePlanMapView';
import { useMobilePlanDetailState } from './useMobilePlanDetailState';

interface Props {
  plan: RoutePlan;
  onBack: () => void;
  /** "산행 시작" — 위치 권한은 산행 화면이 요청한다 */
  onStartHike: () => void;
}

/** 계획 상세: 뒤로·이름, 통계(거리·오르막·내리막·예상 시간, 출발 일시 기준 도착), "산행 시작"·"GPX 내보내기", 경로 지도 */
export const MobilePlanDetailView = ({ plan, onBack, onStartHike }: Props) => {
  const { summary, routeKey, isExporting, handleExportGpx } = useMobilePlanDetailState(plan);

  return (
    <section className="m-screen m-screen--detail" aria-labelledby="m-plan-detail-title">
      <header className="m-header m-header--detail">
        <button type="button" className="m-header__back" onClick={onBack} aria-label="계획 목록으로 돌아가기">
          ‹ 목록
        </button>
        <h1 className="m-header__title m-header__title--detail" id="m-plan-detail-title">
          {plan.name}
        </h1>
      </header>
      <dl className="m-stats">
        <div className="m-stats__cell">
          <dt className="m-stats__label">거리</dt>
          <dd className="m-stats__value num">{summary.distanceText}</dd>
        </div>
        <div className="m-stats__cell">
          <dt className="m-stats__label">예상 시간</dt>
          <dd className="m-stats__value num">{summary.durationText}</dd>
        </div>
        <div className="m-stats__cell">
          <dt className="m-stats__label">누적 상승</dt>
          <dd className="m-stats__value num">{summary.ascentText}</dd>
        </div>
        <div className="m-stats__cell">
          <dt className="m-stats__label">누적 하강</dt>
          <dd className="m-stats__value num">{summary.descentText}</dd>
        </div>
        <div className="m-stats__cell">
          <dt className="m-stats__label">출발</dt>
          <dd className="m-stats__value num">{summary.departureText}</dd>
        </div>
        <div className="m-stats__cell">
          <dt className="m-stats__label">도착 예상</dt>
          <dd className="m-stats__value num">{summary.arrivalText}</dd>
        </div>
      </dl>
      <div className="m-detail-actions">
        <button type="button" className="btn btn--primary m-detail-actions__start" onClick={onStartHike}>
          산행 시작
        </button>
        <button
          type="button"
          className="btn m-detail-actions__export"
          onClick={handleExportGpx}
          disabled={isExporting}
        >
          {isExporting ? '내보내는 중…' : 'GPX 내보내기'}
        </button>
      </div>
      <MobilePlanMapView path={plan.path} routeKey={routeKey} />
    </section>
  );
};
