import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { ObjectChipView } from '@renderer/ui/common/ObjectChipView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { FieldReportObjectView } from '@renderer/ui/report/FieldReportObjectView';
import { ObjectLinksView } from './ObjectLinksView';
import { ObjectPropertiesView } from './ObjectPropertiesView';
import { PhotoDescriptionView } from './PhotoDescriptionView';
import { PhotoPreviewView } from './PhotoPreviewView';
import { useObjectTabState } from './useObjectTabState';

export const ObjectTabView = () => {
  const {
    fieldReport,
    description,
    favoriteMountain,
    isFavorite,
    isFavoriteBusy,
    isTrail,
    canCreateRouteFromTrail,
    handleCreateRouteFromTrail,
    handleToggleFavorite,
    handleSelectLink,
    handleFlyTo,
    handleOpenExternal,
    handleOpenLicense,
  } = useObjectTabState();

  if (fieldReport) {
    return <FieldReportObjectView key={fieldReport.id} report={fieldReport} />;
  }

  if (!description) {
    return (
      <EmptyStateView
        title="선택된 객체가 없습니다"
        hint="지도에서 봉우리·대피소·등산로·사진·현장 제보를 클릭하면 속성과 연결 객체를 보여줍니다."
      />
    );
  }

  return (
    <div className="inspector-body">
      {description.photo ? (
        <PhotoPreviewView key={`preview:${description.photo.id}`} photo={description.photo} onOpenLicense={handleOpenLicense} />
      ) : null}
      <div className="object-header">
        <div className="object-header__chips">
          <ObjectChipView type={description.ref.type} />
          <span className="object-header__id num">{description.ref.id}</span>
        </div>
        <h3 className="object-header__title">{description.title}</h3>
        <div className="object-header__subtitle">{description.subtitle}</div>
        <div className="button-row">
          <button type="button" className="btn btn--sm" onClick={handleFlyTo} disabled={!description.point}>
            <IconView name={IconName.CROSSHAIR} size={12} />
            지도에서 보기
          </button>
          <button type="button" className="btn btn--sm" onClick={() => void handleOpenExternal()}>
            <IconView name={IconName.EXTERNAL} size={12} />
            {description.externalLabel}
          </button>
          {favoriteMountain ? (
            <button
              type="button"
              className={`btn btn--sm favorite-toggle${isFavorite ? ' btn--active favorite-toggle--on' : ''}`}
              aria-pressed={isFavorite}
              aria-busy={isFavoriteBusy}
              aria-label={`${favoriteMountain.name} 즐겨찾기`}
              onClick={handleToggleFavorite}
            >
              <IconView name={isFavorite ? IconName.STAR_FILLED : IconName.STAR} size={12} />
              {isFavorite ? '즐겨찾기됨' : '즐겨찾기'}
            </button>
          ) : null}
        </div>
        {isTrail ? (
          <div className="button-row">
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={!canCreateRouteFromTrail}
              onClick={handleCreateRouteFromTrail}
              title="등산로 시작·끝을 경유점으로 경로를 만듭니다. 작성 중인 경로가 있으면 끝에 이어 붙입니다"
            >
              <IconView name={IconName.ROUTE} size={12} />
              이 등산로로 경로 만들기
            </button>
          </div>
        ) : null}
      </div>
      {description.photo?.description ? (
        <PhotoDescriptionView key={`description:${description.photo.id}`} text={description.photo.description} />
      ) : null}
      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">속성</span>
          <span className="faint num">{description.properties.length}</span>
        </div>
        <ObjectPropertiesView properties={description.properties} />
      </div>
      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">연결 객체 · Links</span>
        </div>
        <ObjectLinksView groups={description.linkGroups} onSelect={handleSelectLink} />
      </div>
    </div>
  );
};
