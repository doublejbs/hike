import { MOUNTAINS } from '@renderer/data/Mountains';
import { PanelSection } from '@renderer/model/PanelSection';
import { DevicePlanImportBannerView } from '@renderer/ui/account/DevicePlanImportBannerView';
import { CollapsibleSectionView } from '@renderer/ui/common/CollapsibleSectionView';
import { PanelHeaderView } from '@renderer/ui/common/PanelHeaderView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { SAVED_PLANS_SECTION_ID } from '@renderer/ui/shell/useGlobalActions';
import { EastWestTrailSectionsView } from './EastWestTrailSectionsView';
import { LayerControlView } from './LayerControlView';
import { MountainListView } from './MountainListView';
import { MountainSearchView } from './MountainSearchView';
import { SharedPlansView } from '@renderer/ui/share/SharedPlansView';
import { SavedPlansView } from './SavedPlansView';
import { useExplorePanelState } from './useExplorePanelState';
import { useSavedMountainsState } from './useSavedMountainsState';

export const ExplorePanelView = () => {
  const { openSections, planCount, canRefreshPlans, eastWestTrailCount, handleRefreshPlans, handleToggleSection } =
    useExplorePanelState();
  const { favorites, recentMountains, selectedId, handleSelectMountain } = useSavedMountainsState();

  return (
    <aside className="side-panel side-panel--left" aria-label="탐색 패널">
      <PanelHeaderView title="탐색" meta={<span className="num">{MOUNTAINS.length} OBJ</span>} />
      <DevicePlanImportBannerView />
      <div className="side-panel__sections">
        <CollapsibleSectionView
          id="explore-mountains"
          title="산 탐색"
          className="section--fill"
          count={MOUNTAINS.length}
          isOpen={openSections[PanelSection.EXPLORE]}
          onToggle={() => handleToggleSection(PanelSection.EXPLORE)}
        >
          <MountainSearchView />
        </CollapsibleSectionView>
        <CollapsibleSectionView
          id="explore-east-west-trail"
          title="동서트레일"
          count={eastWestTrailCount}
          className="section--pinned section--capped"
          isOpen={openSections[PanelSection.EAST_WEST_TRAIL]}
          onToggle={() => handleToggleSection(PanelSection.EAST_WEST_TRAIL)}
        >
          <EastWestTrailSectionsView />
        </CollapsibleSectionView>
        {/* 즐겨찾기·최근 본 산은 비어 있으면 섹션을 숨긴다 (별 버튼·산 선택으로 채워진다) */}
        {favorites.length > 0 ? (
          <CollapsibleSectionView
            id="explore-favorites"
            title="즐겨찾기"
            count={favorites.length}
            className="section--pinned section--capped"
            isOpen={openSections[PanelSection.FAVORITES]}
            onToggle={() => handleToggleSection(PanelSection.FAVORITES)}
          >
            <MountainListView
              mountains={favorites}
              selectedId={selectedId}
              onSelect={handleSelectMountain}
              ariaLabel="즐겨찾기한 산"
              isFavoritesList
            />
          </CollapsibleSectionView>
        ) : null}
        {recentMountains.length > 0 ? (
          <CollapsibleSectionView
            id="explore-recent"
            title="최근 본 산"
            count={recentMountains.length}
            className="section--pinned section--capped"
            isOpen={openSections[PanelSection.RECENT]}
            onToggle={() => handleToggleSection(PanelSection.RECENT)}
          >
            <MountainListView
              mountains={recentMountains}
              selectedId={selectedId}
              onSelect={handleSelectMountain}
              ariaLabel="최근 본 산"
            />
          </CollapsibleSectionView>
        ) : null}
        <CollapsibleSectionView
          id="explore-layers"
          title="레이어"
          className="section--pinned"
          isOpen={openSections[PanelSection.LAYERS]}
          onToggle={() => handleToggleSection(PanelSection.LAYERS)}
        >
          <LayerControlView />
        </CollapsibleSectionView>
        <CollapsibleSectionView
          id={SAVED_PLANS_SECTION_ID}
          title="저장된 계획"
          count={planCount}
          className="section--pinned section--capped"
          isOpen={openSections[PanelSection.PLANS]}
          onToggle={() => handleToggleSection(PanelSection.PLANS)}
          actions={
            canRefreshPlans ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="목록 새로고침"
                title="새로고침"
                onClick={handleRefreshPlans}
              >
                <IconView name={IconName.REFRESH} size={12} />
              </button>
            ) : undefined
          }
        >
          <SavedPlansView />
          <SharedPlansView />
        </CollapsibleSectionView>
      </div>
    </aside>
  );
};
