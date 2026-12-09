import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { OFFLINE_PACK_BADGE } from '@mobile/util/OfflinePackDisplay';
import type { PlanListSummary } from '@mobile/util/MobilePlanSummary';

interface PlanListRow {
  id: string;
  summary: PlanListSummary;
  /** 이 계획의 오프라인 팩이 있는지 (F32 — "오프라인" 배지) */
  hasOfflinePack: boolean;
}

interface Props {
  status: MobilePlanListStatus;
  rows: PlanListRow[];
  /** 오프라인 저장본 목록일 때 머리 안내 (아니면 null) */
  offlineNotice: string | null;
  /** 오프라인 저장본 목록에서 계정 목록 다시 읽기를 보일지 (목록 읽기 실패 — 온라인) */
  canRetryOnline: boolean;
  onRetry: () => void;
  onOpenPlan: (planId: string) => void;
  onSignIn: () => void;
}

const EMPTY_MESSAGE = '저장한 계획이 없습니다. 데스크탑이나 웹에서 계획을 만들어 저장해 주세요.';
const ERROR_MESSAGE = '저장된 계획 목록을 불러오지 못했습니다.';
const SIGNED_OUT_MESSAGE = '로그인하면 계획을 계정에 저장하고 불러올 수 있습니다.';

/** 계획 탭 본문: 비로그인(로그인)·불러오는 중·실패(다시 시도)·빈 목록·목록·오프라인 저장본 목록(F32) */
export const MobilePlanListView = ({
  status,
  rows,
  offlineNotice,
  canRetryOnline,
  onRetry,
  onOpenPlan,
  onSignIn,
}: Props) => {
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
    <>
      {offlineNotice !== null && (
        <p className="m-offline-notice" role="status">
          <span>{offlineNotice}</span>
          {canRetryOnline ? (
            <button type="button" className="m-offline-notice__retry" onClick={onRetry}>
              다시 시도
            </button>
          ) : null}
        </p>
      )}
      <ul className="m-plan-list">
        {rows.map(({ id, summary, hasOfflinePack }) => (
          <li key={id}>
            <button type="button" className="m-plan-row" onClick={() => onOpenPlan(id)}>
              <span className="m-plan-row__title">{summary.title}</span>
              {hasOfflinePack ? <span className="m-plan-row__badge">{OFFLINE_PACK_BADGE}</span> : null}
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
    </>
  );
};
