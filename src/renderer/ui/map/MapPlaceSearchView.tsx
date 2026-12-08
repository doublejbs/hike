import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { MapPlaceResultsView } from './MapPlaceResultsView';
import { useMapPlaceSearchState } from './useMapPlaceSearchState';

/** 지도 좌상단 지명 검색창 (F1-B): 고른 위치로 지도만 옮긴다 */
export const MapPlaceSearchView = () => {
  const {
    containerRef,
    inputRef,
    query,
    results,
    searchState,
    isPopupShown,
    hasQuery,
    activeIndex,
    listboxId,
    activeOptionId,
    getOptionId,
    handleQueryChange,
    handleQueryKeyDown,
    handleQueryFocus,
    handleQueryBlur,
    handleOptionMouseDown,
    handleClear,
    handleSelectResult,
    handleHoverResult,
  } = useMapPlaceSearchState();

  return (
    <div ref={containerRef} className="place-search">
      <div className="place-search__field">
        <IconView name={IconName.SEARCH} size={12} className="place-search__icon" />
        <input
          ref={inputRef}
          className="input place-search__input"
          type="text"
          role="combobox"
          value={query}
          placeholder="지명 검색"
          aria-label="지명 검색"
          aria-autocomplete="none"
          aria-expanded={isPopupShown}
          aria-controls={isPopupShown ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          autoComplete="off"
          spellCheck={false}
          onChange={handleQueryChange}
          onKeyDown={handleQueryKeyDown}
          onFocus={handleQueryFocus}
          onBlur={handleQueryBlur}
        />
        {hasQuery ? (
          <button
            type="button"
            className="icon-btn place-search__clear"
            aria-label="검색어 지우기"
            title="검색어 지우기"
            onClick={handleClear}
          >
            <IconView name={IconName.CLOSE} size={11} />
          </button>
        ) : (
          <kbd className="place-search__kbd" aria-hidden="true">
            ↵
          </kbd>
        )}
      </div>
      {isPopupShown ? (
        <MapPlaceResultsView
          listboxId={listboxId}
          results={results}
          state={searchState}
          activeIndex={activeIndex}
          getOptionId={getOptionId}
          onSelect={handleSelectResult}
          onHover={handleHoverResult}
          onOptionMouseDown={handleOptionMouseDown}
        />
      ) : null}
    </div>
  );
};
