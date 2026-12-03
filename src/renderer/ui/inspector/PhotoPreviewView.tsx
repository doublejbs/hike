import type { Photo } from '@shared/model/Photo';
import { LoadState } from '@renderer/model/LoadState';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatPhotoAuthor, formatPhotoLicense } from '@renderer/util/PhotoText';
import { usePhotoPreviewState } from './usePhotoPreviewState';

interface Props {
  photo: Photo;
  onOpenLicense: () => Promise<void>;
}

/** 사진 객체 미리보기: 고정 비율 어두운 우물 + 저작자·라이선스 표기 (모두 평문) */
export const PhotoPreviewView = ({ photo, onOpenLicense }: Props) => {
  const { imageState, handleImageLoad, handleImageError } = usePhotoPreviewState();

  return (
    <figure className="photo-preview">
      <div className={`photo-preview__well photo-preview__well--${imageState}`}>
        {imageState === LoadState.ERROR ? (
          <div className="photo-preview__fallback">
            <IconView name={IconName.PHOTO} size={18} />
            <span>미리보기를 불러오지 못했습니다</span>
          </div>
        ) : (
          <>
            <IconView className="photo-preview__placeholder" name={IconName.PHOTO} size={18} />
            <img
              className="photo-preview__image"
              src={photo.thumbnailUrl}
              alt={photo.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              draggable={false}
              onLoad={handleImageLoad}
              onError={handleImageError}
            />
          </>
        )}
      </div>
      <figcaption className="photo-preview__credit">
        <span className="photo-preview__author" title={formatPhotoAuthor(photo)}>
          © {formatPhotoAuthor(photo)}
        </span>
        {photo.licenseUrl ? (
          <button
            type="button"
            className="photo-preview__license"
            title="라이선스 전문 보기"
            onClick={() => void onOpenLicense()}
          >
            {formatPhotoLicense(photo)}
          </button>
        ) : (
          <span className="photo-preview__license">{formatPhotoLicense(photo)}</span>
        )}
      </figcaption>
    </figure>
  );
};
