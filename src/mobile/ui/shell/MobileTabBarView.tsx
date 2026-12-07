import type { MobileTab } from '@mobile/model/MobileTab';
import { MOBILE_TAB_ITEMS } from '@mobile/model/MobileTabItem';

interface Props {
  activeTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
}

/** 하단 탭 막대 (홈 인디케이터 자리만큼 아래 여백) */
export const MobileTabBarView = ({ activeTab, onSelectTab }: Props) => (
  <nav className="m-tabbar" aria-label="주 메뉴">
    {MOBILE_TAB_ITEMS.map((item) => {
      const isActive = item.tab === activeTab;

      return (
        <button
          key={item.tab}
          type="button"
          className={`m-tabbar__item${isActive ? ' m-tabbar__item--active' : ''}`}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => onSelectTab(item.tab)}
        >
          {item.label}
        </button>
      );
    })}
  </nav>
);
