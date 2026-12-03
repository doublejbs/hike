/** 취소 신호를 받아 결과를 돌려주는 작업 하나 (예: 미러 서버 하나에 보내는 요청) */
export type HedgedTask<T> = (signal: AbortSignal) => Promise<T>;

interface HedgedRequestOptions<T> {
  /** 시도 순서대로 나열한 작업 */
  tasks: Array<HedgedTask<T>>;
  /** 마지막으로 시작한 작업 뒤 이 시간(ms)이 지나도록 성공한 작업이 없으면 다음 작업을 추가로 시작한다 */
  staggerMs: number;
}

const NO_TASK_MESSAGE = '실행할 작업이 없습니다.';
const ALL_FAILED_MESSAGE = '모든 작업이 실패했습니다.';

/**
 * 시차 헤징: 첫 작업을 시작하고, 마지막으로 시작한 작업 뒤 staggerMs가 지나도록 성공한 작업이 없으면
 * 앞선 작업은 취소하지 않은 채 다음 작업을 추가로 시작한다. 작업이 실패하면 staggerMs를 기다리지 않고 바로 다음 작업을 시작한다.
 * 가장 먼저 성공한 결과를 채택하고 나머지 진행 중 작업은 AbortSignal로 취소한다.
 * 한꺼번에 모두 시작하지 않으므로 staggerMs 안에 끝나는 요청은 하나뿐이지만, 그보다 느리면 중복 요청이 생긴다.
 * 모든 작업이 실패하면 마지막 오류로 reject.
 */
export const runHedged = async <T>({ tasks, staggerMs }: HedgedRequestOptions<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    if (tasks.length === 0) {
      reject(new Error(NO_TASK_MESSAGE));

      return;
    }

    const controllers: AbortController[] = [];
    let nextIndex = 0;
    let pendingCount = 0;
    let isSettled = false;
    let lastError: unknown = new Error(ALL_FAILED_MESSAGE);
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const handleSuccess = (index: number, value: T) => {
      if (isSettled) {
        return;
      }

      isSettled = true;
      clearTimer();
      controllers.forEach((controller, controllerIndex) => {
        if (controllerIndex !== index) {
          controller.abort();
        }
      });
      resolve(value);
    };

    const handleFailure = (error: unknown) => {
      if (isSettled) {
        return;
      }

      lastError = error;
      pendingCount -= 1;

      if (nextIndex < tasks.length) {
        // 실패하면 stagger를 기다리지 않고 바로 다음을 시작한다
        startNext();

        return;
      }

      if (pendingCount === 0) {
        isSettled = true;
        clearTimer();
        reject(lastError);
      }
    };

    const startNext = () => {
      clearTimer();

      const index = nextIndex;
      const task = tasks[index];

      if (!task) {
        return;
      }

      nextIndex += 1;
      pendingCount += 1;

      const controller = new AbortController();

      controllers.push(controller);

      if (nextIndex < tasks.length) {
        timer = setTimeout(startNext, staggerMs);
      }

      const run = async (): Promise<T> => task(controller.signal);

      run().then(
        (value) => handleSuccess(index, value),
        (error: unknown) => handleFailure(error),
      );
    };

    startNext();
  });
