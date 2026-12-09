import { LatestDepartureDisplayMode } from '@renderer/model/LatestDepartureDisplayMode';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { KpiCellView } from './KpiCellView';
import type { TimetableSummaryDisplay } from './useTimetableState';

interface Props {
  summary: TimetableSummaryDisplay;
}

/**
 * 산행 시간표 요약: 전체 소요·이동·도착 예정, 휴식·머묾 내역, 늦어도 출발 (F27-D).
 * 숙박이 있으면 전체 일정(일수)·걷는 시간 합계·최종 도착 예정을 보인다 (F30)
 */
export const TimetableSummaryView = ({ summary }: Props) => (
  <>
    {summary.isMultiDay ? (
      <div className="kpi-grid">
        <KpiCellView label="전체 일정" value={summary.tripDays} />
        <KpiCellView label="걷는 시간" value={summary.total} sub="휴식·머묾 포함" />
        <KpiCellView label="도착 예정" value={summary.arrival} unit={summary.arrivalDayOffset} />
      </div>
    ) : (
      <div className="kpi-grid">
        <KpiCellView label="전체 소요" value={summary.total} sub="휴식·머묾 포함" />
        <KpiCellView label="이동" value={summary.moving} />
        <KpiCellView label="도착 예정" value={summary.arrival} unit={summary.arrivalDayOffset} />
      </div>
    )}
    <div className="timetable-breakdown faint num">{summary.pauseBreakdown}</div>
    {summary.latestDepartureMode === LatestDepartureDisplayMode.AVAILABLE ? (
      <div className="timetable-latest">
        <span className="num">{summary.latestDepartureText}</span>
        <span className="faint">{summary.latestDepartureBasis}</span>
      </div>
    ) : null}
    {summary.latestDepartureMode === LatestDepartureDisplayMode.IMPOSSIBLE ? (
      <CalloutView level={ToastLevel.WARNING} title={summary.latestDepartureText}>
        {summary.latestDepartureImpossibleDetail}
      </CalloutView>
    ) : null}
  </>
);
