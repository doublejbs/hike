interface Props {
  planName: string;
  onBack: () => void;
}

/**
 * 계획 상세 머리 (docs/MobileSpec.md 14.1): 지도 위 왼쪽 위에 띄운 "‹ 목록" 버튼과 계획 이름(한 줄, 넘치면 말줄임).
 * 반투명 배경, 안전 영역 아래. 오른쪽 위의 접힌 지도 출처 표기와 겹치지 않게 오른쪽을 비운다 (Mobile.css)
 */
export const MobilePlanDetailHeaderView = ({ planName, onBack }: Props) => (
  <header className="m-detail-header">
    <button
      type="button"
      className="m-detail-header__back"
      onClick={onBack}
      aria-label="계획 목록으로 돌아가기"
    >
      ‹ 목록
    </button>
    <h1 className="m-detail-header__title" id="m-plan-detail-title">
      {planName}
    </h1>
  </header>
);
