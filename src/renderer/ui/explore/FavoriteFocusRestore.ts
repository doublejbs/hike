import { FocusRestoreStep } from '@renderer/model/FocusRestoreStep';

/** 되돌아온 행을 찾는 최대 프레임 수 (섹션이 사라졌다 다시 마운트되는 데 걸리는 프레임보다 넉넉히) */
export const MAX_FOCUS_RESTORE_FRAMES = 10;

interface Focusable {
  focus: () => void;
}

interface FocusRestoreInput {
  /** 사용자가 그 사이 포커스를 옮기지 않았는지 */
  isUntouched: boolean;
  /** 되돌아온 행의 별 버튼을 찾았는지 */
  hasTarget: boolean;
  /** 0부터 센 이번 프레임 번호 */
  frame: number;
}

export interface FocusRestoreDependencies<T extends Focusable> {
  /** 다음 프레임에 실행 (requestAnimationFrame) */
  requestFrame: (callback: () => void) => void;
  /** 사용자가 그 사이 포커스를 옮기지 않았는지 (프레임마다 다시 읽는다) */
  readFocusUntouched: () => boolean;
  /** 되돌아온 행의 별 버튼 (아직 그려지지 않았으면 null) */
  findTarget: () => T | null;
}

/**
 * 해제 직전 옮겨 둔 곳에 포커스가 그대로인지. 옮겨 둔 요소가 사라져 body·null로 돌아간 경우도 그대로로 본다.
 */
export const isFocusUntouched = (active: unknown, movedTo: unknown, body: unknown): boolean =>
  active === movedTo || active === null || active === body;

/** 이번 프레임에 할 일: 사용자가 포커스를 옮겼으면 그만두고, 행이 있으면 포커스, 없으면 상한까지 다시 시도 */
export const decideFocusRestoreStep = ({
  isUntouched,
  hasTarget,
  frame,
}: FocusRestoreInput): FocusRestoreStep => {
  if (!isUntouched) {
    return FocusRestoreStep.STOP;
  }

  if (hasTarget) {
    return FocusRestoreStep.FOCUS;
  }

  return frame + 1 < MAX_FOCUS_RESTORE_FRAMES ? FocusRestoreStep.RETRY : FocusRestoreStep.STOP;
};

/**
 * 다음 프레임부터 되돌아온 행의 별 버튼을 찾아 포커스한다.
 * 마지막 즐겨찾기라 섹션이 사라졌다 다시 마운트되면 행이 몇 프레임 늦게 그려질 수 있어, 상한까지 프레임마다 다시 찾는다.
 */
export const scheduleFocusRestore = <T extends Focusable>({
  requestFrame,
  readFocusUntouched,
  findTarget,
}: FocusRestoreDependencies<T>): void => {
  const runFrame = (frame: number): void => {
    const isUntouched = readFocusUntouched();
    const target = isUntouched ? findTarget() : null;
    const step = decideFocusRestoreStep({ isUntouched, hasTarget: target !== null, frame });

    if (step === FocusRestoreStep.FOCUS) {
      target?.focus();
    } else if (step === FocusRestoreStep.RETRY) {
      requestFrame(() => runFrame(frame + 1));
    }
  };

  requestFrame(() => runFrame(0));
};
