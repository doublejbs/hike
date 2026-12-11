import { formatBusinessInfoLines } from '../../../shared/billing/BusinessInfo';

interface Props {
  hasTermsLink: boolean;
  hasPrivacyLink: boolean;
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
}

const BUSINESS_INFO_LINES = formatBusinessInfoLines();

/** 구독 화면 아래쪽: 이용약관·개인정보처리방침 링크(주소가 없으면 숨긴다)와 사업자 정보 */
export const SubscriptionFooterView = ({ hasTermsLink, hasPrivacyLink, onOpenTerms, onOpenPrivacy }: Props) => {
  return (
    <footer className="subscription-dialog__footer">
      {hasTermsLink || hasPrivacyLink ? (
        <div className="subscription-dialog__links">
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
        </div>
      ) : null}
      <address className="subscription-dialog__business">
        {BUSINESS_INFO_LINES.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </address>
    </footer>
  );
};
