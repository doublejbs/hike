import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  mountainName: string;
  isFavorite: boolean;
  onToggle: () => void;
  /** 서버 응답을 기다리는 중 (aria-busy) */
  isBusy?: boolean;
  /** 덧붙일 클래스 (목록 행 배치용) */
  className?: string;
  /** 목록 안에서 버튼을 찾기 위한 산 id (해제 후 포커스 이동) */
  mountainId?: string;
}

/** 즐겨찾기 별 토글 (aria-pressed로 상태를 알린다) */
export const FavoriteStarButtonView = ({
  mountainName,
  isFavorite,
  onToggle,
  isBusy = false,
  className,
  mountainId,
}: Props) => (
  <button
    type="button"
    className={`icon-btn star-btn${isFavorite ? ' star-btn--on' : ''}${className ? ` ${className}` : ''}`}
    aria-pressed={isFavorite}
    aria-busy={isBusy}
    data-mountain-id={mountainId}
    aria-label={`${mountainName} 즐겨찾기`}
    title={isFavorite ? '즐겨찾기 해제' : '즐겨찾기에 추가'}
    onClick={onToggle}
  >
    <IconView name={isFavorite ? IconName.STAR_FILLED : IconName.STAR} size={12} />
  </button>
);
