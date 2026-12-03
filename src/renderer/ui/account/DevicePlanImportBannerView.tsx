import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { useDevicePlanImportState } from './useDevicePlanImportState';

/** 로그인 후 한 번: 기기에 저장된 계획을 계정으로 가져올지 묻는다 (기기 쪽은 지우지 않는다) */
export const DevicePlanImportBannerView = () => {
  const { isVisible, isImporting, count, handleImport, handleDismiss } = useDevicePlanImportState();

  if (!isVisible) {
    return null;
  }

  return (
    <section className="import-banner" aria-label="기기 계획 가져오기">
      <IconView name={IconName.IMPORT} size={13} className="import-banner__icon" />
      <div className="import-banner__body">
        <div className="import-banner__title">
          기기에 저장된 계획 <span className="num">{count}</span>개를 계정으로 가져오기
        </div>
        <div className="import-banner__hint">
          계정에 같은 계획이 있으면 더 최근에 고친 쪽을 남깁니다. 기기 쪽은 지우지 않습니다.
        </div>
        <div className="button-row">
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={handleImport}
            disabled={isImporting}
          >
            {isImporting ? '가져오는 중…' : '가져오기'}
          </button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={handleDismiss}
            disabled={isImporting}
          >
            닫기
          </button>
        </div>
      </div>
    </section>
  );
};
