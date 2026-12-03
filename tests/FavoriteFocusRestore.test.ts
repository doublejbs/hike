import { describe, expect, it, vi } from 'vitest';
import { FocusRestoreStep } from '@renderer/model/FocusRestoreStep';
import {
  MAX_FOCUS_RESTORE_FRAMES,
  decideFocusRestoreStep,
  isFocusUntouched,
  scheduleFocusRestore,
} from '@renderer/ui/explore/FavoriteFocusRestore';

/** requestAnimationFrame 대신 한 프레임씩 직접 돌리는 큐 */
const createFrameQueue = () => {
  const callbacks: Array<() => void> = [];
  const requestFrame = vi.fn((callback: () => void) => {
    callbacks.push(callback);
  });

  return {
    requestFrame,
    runFrame: () => callbacks.shift()?.(),
    runAll: () => {
      while (callbacks.length > 0) {
        callbacks.shift()?.();
      }
    },
  };
};

describe('FavoriteFocusRestore — 판단 (순수 함수)', () => {
  it('포커스가 옮겨 둔 곳·body·없음이면 사용자가 건드리지 않은 것으로 본다', () => {
    const movedTo = { id: 'moved' };
    const body = { id: 'body' };

    expect(isFocusUntouched(movedTo, movedTo, body)).toBe(true);
    expect(isFocusUntouched(body, movedTo, body)).toBe(true);
    expect(isFocusUntouched(null, movedTo, body)).toBe(true);
    expect(isFocusUntouched({ id: 'other' }, movedTo, body)).toBe(false);
  });

  it('사용자가 포커스를 옮겼으면 멈추고, 행이 있으면 포커스, 없으면 상한까지 다시 시도한다', () => {
    expect(decideFocusRestoreStep({ isUntouched: false, hasTarget: true, frame: 0 })).toBe(
      FocusRestoreStep.STOP,
    );
    expect(decideFocusRestoreStep({ isUntouched: true, hasTarget: true, frame: 0 })).toBe(
      FocusRestoreStep.FOCUS,
    );
    expect(decideFocusRestoreStep({ isUntouched: true, hasTarget: false, frame: 0 })).toBe(
      FocusRestoreStep.RETRY,
    );
    expect(
      decideFocusRestoreStep({
        isUntouched: true,
        hasTarget: false,
        frame: MAX_FOCUS_RESTORE_FRAMES - 2,
      }),
    ).toBe(FocusRestoreStep.RETRY);
    expect(
      decideFocusRestoreStep({
        isUntouched: true,
        hasTarget: false,
        frame: MAX_FOCUS_RESTORE_FRAMES - 1,
      }),
    ).toBe(FocusRestoreStep.STOP);
  });
});

describe('FavoriteFocusRestore — 프레임 재시도', () => {
  it('섹션이 다시 마운트돼 행이 몇 프레임 뒤에 나타나도 그 행의 별 버튼으로 포커스를 돌려놓는다', () => {
    const frames = createFrameQueue();
    const target = { focus: vi.fn() };
    let renderedAfterFrame = 3;

    scheduleFocusRestore({
      requestFrame: frames.requestFrame,
      readFocusUntouched: () => true,
      findTarget: () => {
        renderedAfterFrame -= 1;

        return renderedAfterFrame <= 0 ? target : null;
      },
    });

    frames.runFrame();
    frames.runFrame();
    expect(target.focus).not.toHaveBeenCalled();
    frames.runFrame();
    frames.runAll();

    expect(target.focus).toHaveBeenCalledTimes(1);
    expect(frames.requestFrame).toHaveBeenCalledTimes(3);
  });

  it('행이 끝내 나타나지 않으면 상한 프레임 뒤에 포기한다', () => {
    const frames = createFrameQueue();
    const findTarget = vi.fn(() => null);

    scheduleFocusRestore({ requestFrame: frames.requestFrame, readFocusUntouched: () => true, findTarget });
    frames.runAll();

    expect(findTarget).toHaveBeenCalledTimes(MAX_FOCUS_RESTORE_FRAMES);
    expect(frames.requestFrame).toHaveBeenCalledTimes(MAX_FOCUS_RESTORE_FRAMES);
  });

  it('기다리는 사이 사용자가 포커스를 옮기면 행이 나타나도 건드리지 않는다', () => {
    const frames = createFrameQueue();
    const target = { focus: vi.fn() };
    let isUntouched = true;
    let frame = 0;

    scheduleFocusRestore({
      requestFrame: frames.requestFrame,
      readFocusUntouched: () => isUntouched,
      findTarget: () => {
        frame += 1;

        return frame >= 3 ? target : null;
      },
    });
    frames.runFrame();
    isUntouched = false;
    frames.runAll();

    expect(target.focus).not.toHaveBeenCalled();
  });
});
