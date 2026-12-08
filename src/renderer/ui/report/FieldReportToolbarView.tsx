import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { useFieldReportToolbarState } from './useFieldReportToolbarState';

/** 지도 툴바의 "제보" 버튼과 제보 모드 안내 (F22) */
export const FieldReportToolbarView = () => {
  const { isEnabled, isPicking, handleToggleReporting } = useFieldReportToolbarState();

  if (!isEnabled) {
    return null;
  }

  return (
    <>
      <div className="map-toolbar__group">
        <button
          type="button"
          className={`btn btn--sm${isPicking ? ' btn--active' : ''}`}
          aria-pressed={isPicking}
          title="지도를 클릭해 등산로 현장 상황을 제보합니다"
          onClick={handleToggleReporting}
        >
          <IconView name={IconName.WARNING} size={12} />
          제보
        </button>
      </div>
      {isPicking ? (
        <div className="map-toolbar__hint" role="status">
          <span className="status-dot status-dot--loading" />
          지도를 클릭해 제보 위치를 고르세요 · Esc 취소
        </div>
      ) : null}
    </>
  );
};
