import type { FieldReport } from '@shared/report/FieldReport';
import { ObjectType } from '@renderer/model/ObjectType';
import { ObjectChipView } from '@renderer/ui/common/ObjectChipView';
import { FieldReportKindBadgeView } from './FieldReportKindBadgeView';
import { useFieldReportDetailState } from './useFieldReportDetailState';

interface Props {
  report: FieldReport;
}

/** 인스펙터 객체 탭의 현장 제보 (F22): 종류·메모·"N시간 전 제보"·만료까지·위치, 내 제보면 삭제(확인 후) */
export const FieldReportObjectView = ({ report }: Props) => {
  const state = useFieldReportDetailState(report);

  return (
    <div className="inspector-body">
      <div className="object-header">
        <div className="object-header__chips">
          <ObjectChipView type={ObjectType.FIELD_REPORT} />
          {report.isMine ? <span className="chip chip--accent">내 제보</span> : null}
        </div>
        <h3 className="object-header__title">
          <FieldReportKindBadgeView label={state.kindLabel} color={state.kindColor} glyph={state.kindGlyph} />
        </h3>
        <div className="object-header__subtitle">
          {state.ageLabel} · {state.expiryLabel}
        </div>
      </div>
      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">메모</span>
        </div>
        <p className="report-note">{state.note}</p>
      </div>
      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">속성</span>
        </div>
        <dl className="report-properties">
          <dt>종류</dt>
          <dd>
            {state.kindLabel} · {state.kindHint}
          </dd>
          <dt>위치</dt>
          <dd className="num">{state.coordinateText}</dd>
          {state.elevationText ? (
            <>
              <dt>고도</dt>
              <dd className="num">{state.elevationText}</dd>
            </>
          ) : null}
        </dl>
      </div>
      {state.canDelete ? (
        <div className="inspector-section report-delete">
          {state.isConfirmingDelete ? (
            <>
              <span className="report-delete__text">이 제보를 지울까요? 되돌릴 수 없습니다.</span>
              <div className="button-row">
                <button type="button" className="btn btn--sm" onClick={state.handleCancelDelete}>
                  취소
                </button>
                <button type="button" className="btn btn--sm btn--danger" onClick={state.handleConfirmDelete}>
                  삭제
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              className="btn btn--sm btn--danger"
              disabled={state.isDeleting}
              onClick={state.handleRequestDelete}
            >
              {state.isDeleting ? '지우는 중…' : '삭제'}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
};
