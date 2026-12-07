import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  displayName: string | null;
  email: string | null;
  onSignOut: () => void;
}

/** 설정 — 계정: 표시 이름·이메일, 로그아웃 */
export const MobileAccountGroupView = ({ displayName, email, onSignOut }: Props) => (
  <MobileSettingsGroupView id="m-settings-account" title="계정">
    <div className="m-row m-row--static">
      <span className="m-row__primary">{displayName ?? email ?? '계정'}</span>
      {displayName && email ? <span className="m-row__secondary">{email}</span> : null}
    </div>
    <button type="button" className="m-row m-row--danger" onClick={onSignOut}>
      로그아웃
    </button>
  </MobileSettingsGroupView>
);
