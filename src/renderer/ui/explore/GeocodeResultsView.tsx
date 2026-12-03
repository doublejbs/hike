import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { LoadState } from '@renderer/model/LoadState';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { formatCoordinate } from '@renderer/util/Format';

interface Props {
  results: GeocodeResult[];
  state: LoadState;
  onSelect: (result: GeocodeResult) => void;
}

export const GeocodeResultsView = ({ results, state, onSelect }: Props) => {
  if (state === LoadState.IDLE) {
    return null;
  }

  return (
    <div className="geocode">
      <div className="geocode__header caps">지명 검색 결과</div>
      {state === LoadState.LOADING ? <SkeletonRowsView rows={3} /> : null}
      {state === LoadState.READY && results.length === 0 ? (
        <div className="geocode__empty faint">검색 결과가 없습니다.</div>
      ) : null}
      <ul className="list">
        {results.map((result) => (
          <li key={result.id}>
            <button type="button" className="list-row" onClick={() => onSelect(result)}>
              <span className="list-row__main">
                <span className="list-row__title">{result.name}</span>
                <span className="list-row__sub">{result.label}</span>
              </span>
              <span className="list-row__side">
                <span className="chip">{result.category}</span>
                <span className="list-row__region num">{formatCoordinate(result.point.lat, result.point.lng)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
