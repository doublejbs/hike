import type { MouseEvent } from 'react';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { LoadState } from '@renderer/model/LoadState';

interface Props {
  listboxId: string;
  results: GeocodeResult[];
  state: LoadState;
  activeIndex: number;
  getOptionId: (index: number) => string;
  onSelect: (result: GeocodeResult) => void;
  onHover: (index: number) => void;
  /** 결과를 눌러도 입력 포커스가 떠나지 않게(blur로 목록이 닫히지 않게) 기본 동작을 막는다 */
  onOptionMouseDown: (event: MouseEvent<HTMLLIElement>) => void;
}

/** 지도 위 지명 검색 결과 드롭다운 (이름 굵게 + 주소 한 줄 말줄임) */
export const MapPlaceResultsView = ({
  listboxId,
  results,
  state,
  activeIndex,
  getOptionId,
  onSelect,
  onHover,
  onOptionMouseDown,
}: Props) => (
  <div className="place-search__popover">
    {state === LoadState.LOADING ? (
      <div className="place-search__status" role="status">
        <span className="status-dot status-dot--loading" />
        검색 중…
      </div>
    ) : null}
    {state === LoadState.READY && results.length === 0 ? (
      <div className="place-search__status" role="status">
        검색 결과가 없습니다
      </div>
    ) : null}
    <ul id={listboxId} className="place-search__list" role="listbox" aria-label="지명 검색 결과">
      {results.map((result, index) => (
        <li
          key={result.id}
          id={getOptionId(index)}
          className={`place-search__option${index === activeIndex ? ' place-search__option--active' : ''}`}
          role="option"
          aria-selected={index === activeIndex}
          onMouseDown={onOptionMouseDown}
          onMouseEnter={() => onHover(index)}
          onClick={() => onSelect(result)}
        >
          <span className="place-search__name">{result.name}</span>
          <span className="place-search__label" title={result.label}>
            {result.label}
          </span>
        </li>
      ))}
    </ul>
  </div>
);
