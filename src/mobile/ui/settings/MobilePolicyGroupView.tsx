import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  hasPrivacyPolicy: boolean;
  hasTerms: boolean;
  onOpenPrivacyPolicy: () => void;
  onOpenTerms: () => void;
}

/** 설정 — 개인정보처리방침·이용약관 링크 (둘 다 없으면 묶음을 그리지 않는다) */
export const MobilePolicyGroupView = ({
  hasPrivacyPolicy,
  hasTerms,
  onOpenPrivacyPolicy,
  onOpenTerms,
}: Props) => {
  if (!hasPrivacyPolicy && !hasTerms) {
    return null;
  }

  return (
    <MobileSettingsGroupView id="m-settings-policy" title="약관 및 정책">
      {hasPrivacyPolicy ? (
        <button type="button" className="m-row m-row--link" onClick={onOpenPrivacyPolicy}>
          개인정보처리방침
        </button>
      ) : null}
      {hasTerms ? (
        <button type="button" className="m-row m-row--link" onClick={onOpenTerms}>
          이용약관
        </button>
      ) : null}
    </MobileSettingsGroupView>
  );
};
