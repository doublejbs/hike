import type { CSSProperties } from 'react';
import type { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { useThumbnailState } from './useThumbnailState';

interface Props {
  url: string;
  /** 바깥 span 클래스 */
  className: string;
  /** img 클래스 */
  imageClassName: string;
  /** 로드 실패 시 대신 보여줄 아이콘 */
  fallbackIcon: IconName;
  fallbackIconSize: number;
  style?: CSSProperties;
  /** 화면에 가까워질 때 로드할지 여부 */
  isLazy?: boolean;
}

/** 사진 썸네일. 로드에 실패하면 아이콘으로 대신한다 */
export const ThumbnailImageView = ({
  url,
  className,
  imageClassName,
  fallbackIcon,
  fallbackIconSize,
  style,
  isLazy = false,
}: Props) => {
  const { isFailed, handleError } = useThumbnailState(url);

  return (
    <span className={className} style={style}>
      {isFailed ? (
        <IconView name={fallbackIcon} size={fallbackIconSize} />
      ) : (
        <img
          className={imageClassName}
          src={url}
          alt=""
          loading={isLazy ? 'lazy' : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={handleError}
        />
      )}
    </span>
  );
};
