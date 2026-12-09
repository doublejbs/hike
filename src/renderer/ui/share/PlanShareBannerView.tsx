import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { usePlanShareBannerState } from './usePlanShareBannerState';

/** 공유받은 계획 배너 (F31, 경로 탭 맨 위). 공유받은 계획이 아니거나 주인이면 그리지 않는다 */
export const PlanShareBannerView = () => {
  const { isVisible, text, isEditable, canCopy, canLogin, canJoin, handleCopy, handleLogin, handleJoin } =
    usePlanShareBannerState();

  if (!isVisible || !text) {
    return null;
  }

  return (
    <div className={`share-banner${isEditable ? ' share-banner--editable' : ''}`} role="status">
      <div className="share-banner__header">
        <IconView name={isEditable ? IconName.PENCIL : IconName.LINK} size={12} />
        <span className="share-banner__title">{text.title}</span>
      </div>
      <p className="share-banner__text">{text.description}</p>
      {canCopy || canLogin || canJoin ? (
        <div className="button-row">
          {canLogin ? (
            <button type="button" className="btn btn--sm btn--primary" onClick={handleLogin}>
              로그인
            </button>
          ) : null}
          {canJoin ? (
            <button type="button" className="btn btn--sm btn--primary" onClick={handleJoin}>
              수정 참여
            </button>
          ) : null}
          {canCopy ? (
            <button type="button" className="btn btn--sm" onClick={handleCopy}>
              <IconView name={IconName.SAVE} size={11} />내 계획으로 복사
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
