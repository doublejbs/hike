import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { CorruptedPlansView } from './CorruptedPlansView';
import { SavedPlanRowView } from './SavedPlanRowView';
import { useSavedPlansState } from './useSavedPlansState';

export const SavedPlansView = () => {
  const {
    plans,
    currentPlanId,
    isSignedIn,
    isFirstLoading,
    isLoadFailed,
    handleLoad,
    handleDelete,
    handleShare,
    handleRetry,
    handleOpenLogin,
  } = useSavedPlansState();

  if (!isSignedIn) {
    return (
      <EmptyStateView
        title="로그인하면 계획을 계정에 저장하고 불러올 수 있습니다."
        hint={
          <button type="button" className="btn btn--sm" onClick={handleOpenLogin}>
            로그인
          </button>
        }
      />
    );
  }

  if (isFirstLoading) {
    return <SkeletonRowsView rows={3} />;
  }

  // 읽지 못한 목록을 "저장된 계획 없음"으로 보이지 않게 오류와 다시 시도를 보여 준다
  if (isLoadFailed) {
    return (
      <div role="alert">
        <EmptyStateView
          title="계획 목록을 불러오지 못했습니다"
          hint={
            <button type="button" className="btn btn--sm" onClick={handleRetry}>
              다시 시도
            </button>
          }
        />
      </div>
    );
  }

  return (
    <>
      {plans.length === 0 ? (
        <EmptyStateView title="저장된 계획이 없습니다" hint="경로를 만든 뒤 상단의 저장(⌘S)을 누르세요." />
      ) : (
        <ul className="list">
          {plans.map((plan) => (
            <SavedPlanRowView
              key={plan.id}
              plan={plan}
              isCurrent={plan.id === currentPlanId}
              onLoad={handleLoad}
              onDelete={handleDelete}
              onShare={handleShare}
            />
          ))}
        </ul>
      )}
      <CorruptedPlansView />
    </>
  );
};
