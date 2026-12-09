import { PaidFeature } from '@shared/billing/PaidFeature';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import type { RouteSchedule } from '@renderer/util/RouteSchedule';
import { TimetableSettingsView } from './TimetableSettingsView';
import { TimetableSummaryView } from './TimetableSummaryView';
import { TimetableTableView } from './TimetableTableView';
import { useTimetableState } from './useTimetableState';

interface Props {
  /** 경로 탭에서 한 번 계산한 일정 */
  schedule: RouteSchedule;
  isTimetableAvailable: boolean;
}

/** 경로 탭 "산행 시간표" 섹션 (F27-D). 경로가 없으면 보이지 않고, 잠긴 계정에는 잠금 뷰를 보인다 */
export const TimetableSectionView = ({ schedule, isTimetableAvailable }: Props) => {
  const {
    hasRoute,
    isAvailable,
    pace,
    pack,
    restInput,
    paceOptions,
    packOptions,
    groups,
    hasRows,
    overnightLockLabel,
    summary,
    handlePaceChange,
    handlePackChange,
    handleRestChange,
    handleRestBlur,
    handleRestKeyDown,
    handleStayChange,
    handleStayBlur,
    handleStayKeyDown,
    handleOvernightToggle,
    handleOvernightTimeChange,
    handleOvernightLockClick,
  } = useTimetableState({ schedule, isTimetableAvailable });

  if (!hasRoute) {
    return null;
  }

  return (
    <div className="inspector-section">
      <div className="inspector-section__header">
        <span className="caps">산행 시간표</span>
        {isAvailable ? <span className="faint">페이스·짐·휴식 반영</span> : null}
      </div>
      {isAvailable ? (
        <>
          <TimetableSettingsView
            pace={pace}
            pack={pack}
            restInput={restInput}
            paceOptions={paceOptions}
            packOptions={packOptions}
            onPaceChange={handlePaceChange}
            onPackChange={handlePackChange}
            onRestChange={handleRestChange}
            onRestBlur={handleRestBlur}
            onRestKeyDown={handleRestKeyDown}
          />
          {hasRows ? (
            <TimetableTableView
              groups={groups}
              overnightLockLabel={overnightLockLabel}
              onStayChange={handleStayChange}
              onStayBlur={handleStayBlur}
              onStayKeyDown={handleStayKeyDown}
              onOvernightToggle={handleOvernightToggle}
              onOvernightTimeChange={handleOvernightTimeChange}
              onOvernightLockClick={handleOvernightLockClick}
            />
          ) : (
            <div className="faint inspector-note">출발 일시와 경로 분석이 끝나면 시간표를 계산합니다.</div>
          )}
          {summary ? <TimetableSummaryView summary={summary} /> : null}
        </>
      ) : (
        <PaidFeatureLockView feature={PaidFeature.TIMETABLE} />
      )}
    </div>
  );
};
