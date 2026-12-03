import { OBJECT_TYPE_META } from '@renderer/data/ObjectCatalog';
import { ObjectType } from '@renderer/model/ObjectType';
import { ThumbnailImageView } from '@renderer/ui/common/ThumbnailImageView';

interface Props {
  url: string;
}

const LINK_THUMBNAIL_ICON_SIZE = 11;

/** 링크 행의 작은 사진 썸네일. 로드에 실패하면 사진 아이콘으로 대신한다 */
export const LinkThumbnailView = ({ url }: Props) => {
  const meta = OBJECT_TYPE_META[ObjectType.PHOTO];

  return (
    <ThumbnailImageView
      url={url}
      className="link-thumb"
      imageClassName="link-thumb__image"
      fallbackIcon={meta.icon}
      fallbackIconSize={LINK_THUMBNAIL_ICON_SIZE}
      style={{ color: meta.color }}
      isLazy
    />
  );
};
