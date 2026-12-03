interface Props {
  hasTermsLink: boolean;
  hasPrivacyLink: boolean;
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
}

/** 구독 화면 아래쪽: 이용약관·개인정보처리방침 링크 (주소가 없으면 숨긴다) */
export const SubscriptionFooterView = ({ hasTermsLink, hasPrivacyLink, onOpenTerms, onOpenPrivacy }: Props) => {
  if (!hasTermsLink && !hasPrivacyLink) {
    return null;
  }

  return (
    <footer className="subscription-dialog__footer">
      {hasTermsLink ? (
        <button type="button" className="subscription-dialog__link" onClick={onOpenTerms}>
          이용약관
        </button>
      ) : null}
      {hasPrivacyLink ? (
        <button type="button" className="subscription-dialog__link" onClick={onOpenPrivacy}>
          개인정보처리방침
        </button>
      ) : null}
    </footer>
  );
};
