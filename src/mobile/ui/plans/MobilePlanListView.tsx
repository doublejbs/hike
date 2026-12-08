import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import type { PlanListSummary } from '@mobile/util/MobilePlanSummary';

interface PlanListRow {
  id: string;
  summary: PlanListSummary;
}

interface Props {
  status: MobilePlanListStatus;
  rows: PlanListRow[];
  onRetry: () => void;
  onOpenPlan: (planId: string) => void;
  onSignIn: () => void;
}

const EMPTY_MESSAGE = '저장한 계획이 없습니다. 데스크탑이나 웹에서 계획을 만들어 저장해 주세요.';
const ERROR_MESSAGE = '저장된 계획 목록을 불러오지 못했습니다.';
const SIGNED_OUT_MESSAGE = '로그인하면 계획을 계정에 저장하고 불러올 수 있습니다.';

/** 계획 탭 본문: 비로그인(로그인)·불러오는 중·실패(다시 시도)·빈 목록·목록 */
export const MobilePlanListView = ({ status, rows, onRetry, onOpenPlan, onSignIn }: Props) => {
  if (status === MobilePlanListStatus.SIGNED_OUT) {
    return (
      <div className="m-state">
        <p className="m-state__text">{SIGNED_OUT_MESSAGE}</p>
        <button type="button" className="btn m-button" onClick={onSignIn}>
          로그인
        </button>
      </div>
    );
  }

  if (status === MobilePlanListStatus.LOADING) {
    return (
      <div className="m-state" role="status">
        <div className="progress m-state__progress" aria-label="계획을 불러오는 중" />
        <p className="m-state__text">계획을 불러오는 중입니다</p>
      </div>
    );
  }

  if (status === MobilePlanListStatus.ERROR) {
    return (
      <div className="m-state" role="alert">
        <p className="m-state__text">{ERROR_MESSAGE}</p>
        <button type="button" className="btn m-button" onClick={onRetry}>
          다시 시도
        </button>
      </div>
    );
  }

  if (status === MobilePlanListStatus.EMPTY) {
    return (
      <div className="m-state">
        <p className="m-state__text">{EMPTY_MESSAGE}</p>
      </div>
    );
  }

  return (
    <ul className="m-plan-list">
      {rows.map(({ id, summary }) => (
        <li key={id}>
          <button type="button" className="m-plan-row" onClick={() => onOpenPlan(id)}>
            <span className="m-plan-row__title">{summary.title}</span>
            <span className="m-plan-row__mountain">{summary.mountainName}</span>
            <span className="m-plan-row__meta">
              <span className="num">{summary.statsText}</span>
              {summary.updatedText ? (
                <span className="m-plan-row__updated">{summary.updatedText}</span>
              ) : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
};
