import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { AccountMenuView } from '@renderer/ui/account/AccountMenuView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { BrandMarkView } from './BrandMarkView';
import { useGlobalActions } from './useGlobalActions';

export const TitleBarView = () => {
  const mountain = useExploreStore((state) => state.mountain);
  const planName = useRouteStore((state) => state.name);
  const planId = useRouteStore((state) => state.planId);
  const hasRoute = useRouteStore((state) => state.path.length >= 2);
  const { handleSave, handleOpenPlans, handleExportGpx, handleImportGpx } = useGlobalActions();

  return (
    <header className="titlebar">
      <div className="titlebar__traffic" aria-hidden="true" />
      <div className="titlebar__brand">
        <BrandMarkView />
        <span className="titlebar__name">RIDGELINE</span>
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
        <button type="button" className="btn btn--sm btn--ghost" onClick={handleExportGpx} disabled={!hasRoute}>
          <IconView name={IconName.EXPORT} size={12} />
          GPX 내보내기
        </button>
        <button type="button" className="btn btn--sm btn--primary" onClick={handleSave} disabled={!hasRoute} title="계획 저장 (⌘S)">
          <IconView name={IconName.SAVE} size={12} />
          저장
        </button>
        <span className="titlebar__divider" aria-hidden="true" />
        <AccountMenuView />
      </div>
    </header>
  );
};
