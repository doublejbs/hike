import { PaidFeature } from '@shared/billing/PaidFeature';
import { SlopeSectionMode } from '@renderer/model/SlopeSectionMode';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { SLOPE_SECTION_TITLE, STEEP_SECTIONS_TITLE } from '@renderer/util/SlopeDisplay';
import { DifficultyBasisView } from './DifficultyBasisView';
import { RouteComparisonView } from './RouteComparisonView';
import { SlopeDistributionView } from './SlopeDistributionView';
import { SteepSectionTableView } from './SteepSectionTableView';
import { useSlopeSectionState } from './useSlopeSectionState';

/** 경로 탭 "경사 분석" 섹션 (F29-E). 경로가 없으면 보이지 않고, 잠긴 계정에는 잠금 뷰를 보인다 */
export const SlopeSectionView = () => {
  const {
    mode,
    message,
    distribution,
    hasSteepSections,
    steepSummary,
    steepRows,
    difficulty,
    planOptions,
    comparePlanId,
    comparison,
    comparisonMessage,
    handleSelectSection,
    handleSectionRowClick,
    handleComparePlanChange,
  } = useSlopeSectionState();

  if (mode === SlopeSectionMode.HIDDEN) {
    return null;
  }

  return (
    <div className="inspector-section">
      <div className="inspector-section__header">
        <span className="caps">{SLOPE_SECTION_TITLE}</span>
      </div>
      {mode === SlopeSectionMode.LOCKED ? <PaidFeatureLockView feature={PaidFeature.SLOPE_ANALYSIS} /> : null}
      {message ? <div className="faint inspector-note">{message}</div> : null}
      {mode === SlopeSectionMode.READY ? (
        <>
          {distribution ? <SlopeDistributionView distribution={distribution} /> : null}
          <div className="slope-block">
            <div className="slope-block__title caps faint">{STEEP_SECTIONS_TITLE}</div>
            <div className={hasSteepSections ? 'slope-steep-summary num' : 'faint inspector-note'}>
              {steepSummary}
            </div>
            {hasSteepSections ? (
              <SteepSectionTableView
                rows={steepRows}
                onSelectRow={handleSelectSection}
                onRowClick={handleSectionRowClick}
              />
            ) : null}
          </div>
          {difficulty ? <DifficultyBasisView basis={difficulty} /> : null}
          <RouteComparisonView
            planOptions={planOptions}
            comparePlanId={comparePlanId}
            comparison={comparison}
            message={comparisonMessage}
            onComparePlanChange={handleComparePlanChange}
          />
        </>
      ) : null}
    </div>
  );
};
