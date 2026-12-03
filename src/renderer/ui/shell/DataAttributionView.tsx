import { Fragment } from 'react';
import { formatDataAttributionActionLabel } from '@renderer/model/DataAttribution';
import { useDataAttributionState } from './useDataAttributionState';

export const DataAttributionView = () => {
  const { attributions, summary, handleOpen, handleFocus, handleBlur } = useDataAttributionState();

  return (
    <div className="statusbar__attribution" title={summary} onBlur={handleBlur}>
      {attributions.map((attribution, index) => (
        <Fragment key={attribution.key}>
          {index > 0 ? (
            <span aria-hidden="true" className="statusbar__attribution-sep">
              ·
            </span>
          ) : null}
          <button
            type="button"
            className="statusbar__attribution-link"
            aria-label={formatDataAttributionActionLabel(attribution)}
            onFocus={handleFocus}
            onClick={() => void handleOpen(attribution)}
          >
            {attribution.label}
          </button>
        </Fragment>
      ))}
    </div>
  );
};
