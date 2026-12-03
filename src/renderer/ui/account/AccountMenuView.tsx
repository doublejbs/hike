import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { useAccountMenuState } from './useAccountMenuState';

const MENU_ID = 'account-menu';

/** 타이틀바 오른쪽 계정 메뉴 (표시 이름 또는 이메일, 로그아웃) */
export const AccountMenuView = () => {
  const {
    isOpen,
    label,
    initial,
    email,
    displayName,
    containerRef,
    triggerRef,
    firstItemRef,
    handleToggle,
    handleTriggerKeyDown,
    handleMenuKeyDown,
    handleSignOut,
  } = useAccountMenuState();

  return (
    <div className="account-menu" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn btn--sm btn--ghost account-menu__trigger${isOpen ? ' account-menu__trigger--open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? MENU_ID : undefined}
        title={email ?? label}
        onClick={handleToggle}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="account-menu__avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="account-menu__label">{label}</span>
        <IconView name={IconName.CHEVRON_DOWN} size={10} />
      </button>
      {isOpen ? (
        <div
          className="account-menu__popup"
          id={MENU_ID}
          role="menu"
          aria-label="계정"
          onKeyDown={handleMenuKeyDown}
        >
          <div className="account-menu__header" role="presentation">
            {displayName ? <div className="account-menu__name">{displayName}</div> : null}
            {email ? <div className="account-menu__email">{email}</div> : null}
            {!displayName && !email ? <div className="account-menu__name">{label}</div> : null}
          </div>
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            className="account-menu__item"
            onClick={handleSignOut}
          >
            <IconView name={IconName.LOG_OUT} size={12} />
            로그아웃
          </button>
        </div>
      ) : null}
    </div>
  );
};
