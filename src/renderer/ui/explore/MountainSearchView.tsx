import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { GeocodeResultsView } from './GeocodeResultsView';
import { MountainListView } from './MountainListView';
import { useMountainSearchState } from './useMountainSearchState';

export const MountainSearchView = () => {
  const {
    query,
    mountains,
    searchResults,
    searchState,
    selectedId,
    handleQueryChange,
    handleQueryKeyDown,
    handleSelectMountain,
    handleSelectResult,
  } = useMountainSearchState();

  return (
    <div className="mountain-search">
      <label className="search-field">
        <IconView name={IconName.SEARCH} size={13} className="search-field__icon" />
        <input
          className="input search-field__input"
          type="search"
          value={query}
          placeholder="산 이름 필터 · Enter로 지명 검색"
          aria-label="산 검색"
          onChange={handleQueryChange}
          onKeyDown={handleQueryKeyDown}
          spellCheck={false}
        />
        <kbd className="search-field__kbd">↵</kbd>
      </label>
      {/* 목록은 섹션 안에서만 스크롤해 아래 레이어·저장된 계획 섹션을 가리지 않는다 */}
      <div className="mountain-search__scroll">
        <GeocodeResultsView results={searchResults} state={searchState} onSelect={handleSelectResult} />
        {mountains.length === 0 ? (
          <EmptyStateView title="일치하는 명산이 없습니다" hint="Enter를 눌러 전체 지명에서 검색하세요." />
        ) : (
          <MountainListView
            mountains={mountains}
            selectedId={selectedId}
            onSelect={handleSelectMountain}
            ariaLabel="명산 목록"
          />
        )}
      </div>
    </div>
  );
};
