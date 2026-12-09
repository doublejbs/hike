import { SharedPlanRowView } from './SharedPlanRowView';
import { useSharedPlansState } from './useSharedPlansState';

/** 저장된 계획 아래 "공유받은 계획" 묶음 (F31 — 내가 편집자인 공유, 로그인 때만) */
export const SharedPlansView = () => {
  const { entries, currentToken, isVisible, isLoadFailed, handleOpen, handleLeave, handleRetry } =
    useSharedPlansState();

  if (!isVisible) {
    return null;
  }

  return (
    <div className="shared-plans">
      <div className="shared-plans__header caps">공유받은 계획</div>
      {isLoadFailed ? (
        <div className="shared-plans__error" role="alert">
          목록을 불러오지 못했습니다.{' '}
          <button type="button" className="btn btn--sm" onClick={handleRetry}>
            다시 시도
          </button>
        </div>
      ) : (
        <ul className="list">
          {entries.map((entry) => (
            <SharedPlanRowView
              key={entry.editToken}
              entry={entry}
              isCurrent={entry.editToken === currentToken}
              onOpen={handleOpen}
              onLeave={handleLeave}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
