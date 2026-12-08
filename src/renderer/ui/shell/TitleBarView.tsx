import { PaidFeature } from '@shared/billing/PaidFeature';
import { PaidFeatureLockVariant } from '@renderer/model/PaidFeatureLockVariant';
import { AccountMenuView } from '@renderer/ui/account/AccountMenuView';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { BrandMarkView } from './BrandMarkView';
import { useTitleBarState } from './useTitleBarState';

export const TitleBarView = () => {
  const {
    mountain,
    planName,
    planId,
    hasRoute,
    canExport,
    isSignedIn,
    handleSave,
    handleOpenPlans,
    handleExportGpx,
    handleImportGpx,
    handleOpenLogin,
  } = useTitleBarState();

  return (
    <header className="titlebar">
      <div className="titlebar__traffic" aria-hidden="true" />
      <div className="titlebar__brand">
        <BrandMarkView />
        <span className="titlebar__name">TRAIL STUDIO</span>
      </div>
      <nav className="titlebar__crumbs" aria-label="현재 위치">
        <span className="titlebar__crumb">산 탐색</span>
        <IconView name={IconName.CHEVRON_RIGHT} size={10} className="titlebar__sep" />
        <span className={`titlebar__crumb${mountain ? ' titlebar__crumb--current' : ''}`}>
          {mountain ? mountain.name : '산을 선택하세요'}
        </span>
        {mountain ? (
          <>
            <IconView name={IconName.CHEVRON_RIGHT} size={10} className="titlebar__sep" />
            <span className="titlebar__crumb titlebar__crumb--current">
              {planName || (hasRoute ? '새 경로' : '경로 없음')}
            </span>
            {planId ? <span className="chip">저장됨</span> : hasRoute ? <span className="chip chip--warning">미저장</span> : null}
          </>
        ) : null}
      </nav>
      <div className="titlebar__actions">
        <button type="button" className="btn btn--sm btn--ghost" onClick={handleOpenPlans} title="저장된 계획 (⌘O)">
          <IconView name={IconName.FOLDER} size={12} />
          불러오기
        </button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={handleImportGpx}>
          <IconView name={IconName.IMPORT} size={12} />
          GPX 가져오기
        </button>
        {canExport ? (
          <button type="button" className="btn btn--sm btn--ghost" onClick={handleExportGpx} disabled={!hasRoute}>
            <IconView name={IconName.EXPORT} size={12} />
            GPX 내보내기
          </button>
        ) : (
          <PaidFeatureLockView feature={PaidFeature.EXPORT} variant={PaidFeatureLockVariant.INLINE} className="btn--ghost" />
        )}
        <button type="button" className="btn btn--sm btn--primary" onClick={handleSave} disabled={!hasRoute} title="계획 저장 (⌘S)">
          <IconView name={IconName.SAVE} size={12} />
          저장
        </button>
        <span className="titlebar__divider" aria-hidden="true" />
        {isSignedIn ? (
          <AccountMenuView />
        ) : (
          <button type="button" className="btn btn--sm" onClick={handleOpenLogin}>
            로그인
          </button>
        )}
      </div>
    </header>
  );
};
