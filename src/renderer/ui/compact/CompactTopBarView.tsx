import { AccountMenuView } from '@renderer/ui/account/AccountMenuView';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';
import { BrandMarkView } from '@renderer/ui/shell/BrandMarkView';

/** 좁은 화면 위쪽 줄 (F33): 앱 이름과 계정 */
export const CompactTopBarView = () => {
  const { isSignedIn, handleOpenLogin } = useLoginPromptState();

  return (
    <header className="compact-topbar">
      <div className="compact-topbar__brand">
        <BrandMarkView />
        <span className="titlebar__name">TRAIL STUDIO</span>
      </div>
      {isSignedIn ? (
        <AccountMenuView />
      ) : (
        <button type="button" className="btn btn--sm btn--primary" onClick={handleOpenLogin}>
          로그인
        </button>
      )}
    </header>
  );
};
