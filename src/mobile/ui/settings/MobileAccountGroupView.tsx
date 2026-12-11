import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  isSignedIn: boolean;
  displayName: string | null;
  email: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  /** 계정 삭제 확인 창 열기 (F35) */
  onDeleteAccount: () => void;
}

/** 설정 — 계정: 로그인했으면 표시 이름·이메일과 로그아웃·계정 삭제(F35), 아니면 "로그인하지 않음"과 로그인 (F12-A) */
export const MobileAccountGroupView = ({ isSignedIn, displayName, email, onSignIn, onSignOut, onDeleteAccount }: Props) => (
  <MobileSettingsGroupView id="m-settings-account" title="계정">
    {isSignedIn ? (
      <>
        <div className="m-row m-row--static">
          <span className="m-row__primary">{displayName ?? email ?? '계정'}</span>
          {displayName && email ? <span className="m-row__secondary">{email}</span> : null}
        </div>
        <button type="button" className="m-row m-row--danger" onClick={onSignOut}>
          로그아웃
        </button>
        <button type="button" className="m-row m-row--danger" onClick={onDeleteAccount}>
          계정 삭제
        </button>
      </>
    ) : (
      <>
        <div className="m-row m-row--static">
          <span className="m-row__primary">로그인하지 않음</span>
        </div>
        <button type="button" className="m-row m-row--link" onClick={onSignIn}>
          로그인
        </button>
      </>
    )}
  </MobileSettingsGroupView>
);
