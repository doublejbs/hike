import { useRef } from 'react';
import type { Mountain } from '@shared/model/Mountain';
import { isFocusUntouched, scheduleFocusRestore } from './FavoriteFocusRestore';

/** 목록이 비어 섹션이 사라질 때 포커스를 옮길 곳 (산 탐색 섹션 머리) */
const FALLBACK_FOCUS_SELECTOR = '#explore-mountains .section__toggle';
/** 즐겨찾기 섹션의 목록 — 마지막 항목 해제로 섹션이 사라졌다 다시 마운트되면 listRef는 사라진 목록을 가리킨다 */
const FAVORITES_LIST_SELECTOR = '#explore-favorites .list';

/**
 * 즐겨찾기 목록에서 별을 눌러 해제하면 그 행이 곧바로 사라져 포커스를 잃는다.
 * 해제 직전에 이웃 행(다음, 없으면 이전)의 별 버튼으로, 마지막 항목이면 산 탐색 섹션으로 포커스를 옮긴다.
 * 해제가 실패해 행이 되돌아오면 포커스를 그 행의 별 버튼으로 돌려놓는다(섹션이 다시 마운트된 경우 포함).
 */
export const useFavoriteListFocusState = (mountains: Mountain[], isRemovalList: boolean) => {
  const listRef = useRef<HTMLUListElement>(null);

  /** 지금 화면에 있는 목록: 이 훅의 목록이 아직 붙어 있으면 그것, 아니면(섹션이 다시 마운트됨) 새 즐겨찾기 목록 */
  const findListRoot = (): ParentNode | null => {
    const list = listRef.current;

    if (list?.isConnected) {
      return list;
    }

    return isRemovalList ? document.querySelector(FAVORITES_LIST_SELECTOR) : null;
  };

  const findStarButton = (mountainId: string | null): HTMLButtonElement | null => {
    if (mountainId === null) {
      return null;
    }

    const buttons = Array.from(
      findListRoot()?.querySelectorAll<HTMLButtonElement>('[data-mountain-id]') ?? [],
    );

    return buttons.find((button) => button.dataset.mountainId === mountainId) ?? null;
  };

  /** 포커스를 옮겼으면 옮긴 요소를, 아니면 null을 돌려준다 */
  const moveFocusBeforeRemoval = (mountain: Mountain): HTMLElement | null => {
    if (!isRemovalList) {
      return null;
    }

    const index = mountains.findIndex((item) => item.id === mountain.id);
    const neighborId = mountains[index + 1]?.id ?? mountains[index - 1]?.id ?? null;
    const target = findStarButton(neighborId) ?? document.querySelector<HTMLElement>(FALLBACK_FOCUS_SELECTOR);

    target?.focus();

    return target;
  };

  /**
   * 되돌아온 행의 별 버튼으로 포커스를 돌려놓는다. 사용자가 그 사이 다른 곳으로 포커스를 옮겼으면 건드리지 않는다.
   * 행은 스토어 갱신 뒤 다음 렌더에서 다시 그려지고, 섹션이 다시 마운트되면 더 늦을 수 있어 몇 프레임(상한 있음) 다시 찾는다.
   */
  const restoreFocusAfterFailedRemoval = (mountain: Mountain, movedTo: HTMLElement): void => {
    scheduleFocusRestore({
      requestFrame: (callback) => {
        requestAnimationFrame(callback);
      },
      readFocusUntouched: () => isFocusUntouched(document.activeElement, movedTo, document.body),
      findTarget: () => findStarButton(mountain.id),
    });
  };

  return { listRef, moveFocusBeforeRemoval, restoreFocusAfterFailedRemoval };
};
