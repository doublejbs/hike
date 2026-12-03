import { ThumbnailImageView } from '@renderer/ui/common/ThumbnailImageView';
import { IconName } from '@renderer/ui/icon/IconName';
import { formatDistance } from '@renderer/util/Format';
import { formatPhotoAttribution } from '@renderer/util/PhotoText';
import { usePhotoCardState } from './usePhotoCardState';

const CARD_THUMBNAIL_ICON_SIZE = 16;

/** 가상 등산 중 현재 위치 300 m 이내 최근접 현장 사진 카드 (컨트롤 바 위 오른쪽) */
export const FlythroughPhotoCardView = () => {
  const { nearby, isVisible, handleSelect } = usePhotoCardState();

  if (!nearby) {
    return null;
  }

  const { photo, distance } = nearby;

  return (
    <button
      type="button"
      className={`photo-card${isVisible ? '' : ' photo-card--hidden'}`}
      title="인스펙터에서 사진 보기 (일시정지)"
      aria-hidden={!isVisible}
      tabIndex={isVisible ? 0 : -1}
      onClick={handleSelect}
    >
      <ThumbnailImageView
        url={photo.thumbnailUrl}
        className="photo-card__thumb"
        imageClassName="photo-card__image"
        fallbackIcon={IconName.PHOTO}
        fallbackIconSize={CARD_THUMBNAIL_ICON_SIZE}
      />
      <span className="photo-card__body">
        <span className="photo-card__meta">
          <span className="caps">근처 사진</span>
          <span className="num">{formatDistance(distance)}</span>
        </span>
        <span className="photo-card__title">{photo.title}</span>
        <span className="photo-card__credit">{formatPhotoAttribution(photo)}</span>
      </span>
    </button>
  );
};
