import { LoadState } from '@renderer/model/LoadState';
import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { EastWestTrailRowView } from './EastWestTrailRowView';
import { useEastWestTrailSectionsState } from './useEastWestTrailSectionsState';

/** 탐색 패널의 동서트레일 구간 목록 (F19): 불러오는 중 · 실패 · 목록 */
export const EastWestTrailSectionsView = () => {
  const { sections, loadState, isSelected, handleOpenSection, handleRetry } = useEastWestTrailSectionsState();

  if (loadState === LoadState.ERROR) {
    return (
      <div role="alert">
        <EmptyStateView
          title="동서트레일 정보를 불러오지 못했습니다"
          hint={
            <button type="button" className="btn btn--sm" onClick={handleRetry}>
              다시 시도
            </button>
          }
        />
      </div>
    );
  }

  if (loadState !== LoadState.READY) {
    return <SkeletonRowsView rows={3} />;
  }

  return (
    <ul className="list" aria-label="동서트레일 구간">
      {sections.map((section) => (
        <EastWestTrailRowView
          key={section.number}
          section={section}
          isSelected={isSelected(section)}
          onOpen={handleOpenSection}
        />
      ))}
    </ul>
  );
};
