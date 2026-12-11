import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { useAccountMenuState } from './useAccountMenuState';

const MENU_ID = 'account-menu';

/** 타이틀바 오른쪽 계정 메뉴 (표시 이름 또는 이메일, Plus 배지, 구독 관리, 로그아웃, 계정 삭제 — F35) */
export const AccountMenuView = () => {
  const {
    isOpen,
    label,
    initial,
    email,
    displayName,
    isSubscriber,
    containerRef,
    triggerRef,
    setItemRef,
    handleToggle,
    handleTriggerKeyDown,
    handleMenuKeyDown,
    handleOpenSubscription,
    handleSignOut,
    handleOpenAccountDelete,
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
        {isSubscriber ? (
          <span className="plus-badge" title="Trail Studio Plus 구독 중">
            Plus
          </span>
        ) : null}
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
            ref={setItemRef(0)}
            type="button"
            role="menuitem"
            className="account-menu__item"
            onClick={handleOpenSubscription}
          >
            <IconView name={IconName.CARD} size={12} />
            구독 관리
            {isSubscriber ? <span className="plus-badge">Plus</span> : null}
          </button>
          <button
            ref={setItemRef(1)}
            type="button"
            role="menuitem"
            className="account-menu__item"
            onClick={handleSignOut}
          >
            <IconView name={IconName.LOG_OUT} size={12} />
            로그아웃
          </button>
          <button
            ref={setItemRef(2)}
            type="button"
            role="menuitem"
            className="account-menu__item account-menu__item--danger"
            onClick={handleOpenAccountDelete}
          >
            <IconView name={IconName.TRASH} size={12} />
            계정 삭제
          </button>
        </div>
      ) : null}
    </div>
  );
};
