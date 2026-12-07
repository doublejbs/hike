import { MobileTab } from './MobileTab';

/** 하단 탭 한 칸 */
export interface MobileTabItem {
  tab: MobileTab;
  label: string;
}

/** 하단 탭 표시 순서·이름 */
export const MOBILE_TAB_ITEMS: readonly MobileTabItem[] = [
  { tab: MobileTab.PLANS, label: '계획' },
  { tab: MobileTab.SETTINGS, label: '설정' },
];

/** 처음 보이는 탭 */
export const DEFAULT_MOBILE_TAB = MobileTab.PLANS;
