import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { usePhotoDescriptionState } from './usePhotoDescriptionState';

interface Props {
  /** HTML이 제거된 평문 설명 */
  text: string;
}

/** 사진 설명: 길면 4줄로 접고 펼칠 수 있다. 항상 텍스트 노드로만 렌더링한다 */
export const PhotoDescriptionView = ({ text }: Props) => {
  const { isExpanded, isClampable, handleToggle } = usePhotoDescriptionState(text);
  const isClamped = isClampable && !isExpanded;

  return (
    <div className="inspector-section">
      <div className="inspector-section__header">
        <span className="caps">설명</span>
      </div>
      <p className={`photo-description${isClamped ? ' photo-description--clamped' : ''}`}>{text}</p>
      {isClampable ? (
        <button
          type="button"
          className="btn btn--ghost btn--sm photo-description__toggle"
          onClick={handleToggle}
        >
          <IconView name={isExpanded ? IconName.CHEVRON_UP : IconName.CHEVRON_DOWN} size={11} />
          {isExpanded ? '접기' : '더 보기'}
        </button>
      ) : null}
    </div>
  );
};
