import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runHedged } from '@shared/util/HedgedRequest';

const STAGGER_MS = 8000;

interface ControlledTask {
  task: (signal: AbortSignal) => Promise<string>;
  /** 시작 여부 */
  isStarted: () => boolean;
  /** 받은 signal이 취소되었는지 */
  isAborted: () => boolean;
  resolve: (value: string) => void;
  reject: (error: Error) => void;
}

/** 시작·취소 여부를 관찰하고 바깥에서 결과를 정할 수 있는 작업 */
const createControlledTask = (): ControlledTask => {
  let started = false;
  let receivedSignal: AbortSignal | null = null;
  let settle: { resolve: (value: string) => void; reject: (error: Error) => void } | null = null;

  return {
    task: async (signal) => {
      started = true;
      receivedSignal = signal;

      return new Promise<string>((resolve, reject) => {
        settle = { resolve, reject };
      });
    },
    isStarted: () => started,
    isAborted: () => receivedSignal?.aborted ?? false,
    resolve: (value) => settle?.resolve(value),
    reject: (error) => settle?.reject(error),
  };
};

describe('HedgedRequest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('첫 작업이 stagger 안에 성공하면 두 번째 작업은 시작하지 않는다', async () => {
    const first = createControlledTask();
    const second = createControlledTask();
    const result = runHedged({ tasks: [first.task, second.task], staggerMs: STAGGER_MS });

    expect(first.isStarted()).toBe(true);
    expect(second.isStarted()).toBe(false);

    await vi.advanceTimersByTimeAsync(2000);
    first.resolve('a');

    await expect(result).resolves.toBe('a');
    await vi.advanceTimersByTimeAsync(STAGGER_MS * 2);
    expect(second.isStarted()).toBe(false);
  });

  it('첫 작업이 늦으면 stagger 뒤 두 번째를 시작하고, 먼저 성공한 쪽을 채택하며 나머지는 취소한다', async () => {
    const first = createControlledTask();
    const second = createControlledTask();
    const third = createControlledTask();
    const result = runHedged({ tasks: [first.task, second.task, third.task], staggerMs: STAGGER_MS });

    await vi.advanceTimersByTimeAsync(STAGGER_MS - 1);
    expect(second.isStarted()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(second.isStarted()).toBe(true);
    expect(third.isStarted()).toBe(false);

    second.resolve('b');

    await expect(result).resolves.toBe('b');
    expect(first.isAborted()).toBe(true);
    expect(second.isAborted()).toBe(false);

    await vi.advanceTimersByTimeAsync(STAGGER_MS * 2);
    expect(third.isStarted()).toBe(false);
  });

  it('첫 작업이 stagger 전에 실패하면 바로 다음 작업을 시작한다', async () => {
    const first = createControlledTask();
    const second = createControlledTask();
    const result = runHedged({ tasks: [first.task, second.task], staggerMs: STAGGER_MS });

    first.reject(new Error('HTTP 504'));
    await vi.advanceTimersByTimeAsync(0);
    expect(second.isStarted()).toBe(true);

    second.resolve('b');
    await expect(result).resolves.toBe('b');
  });

  it('먼저 시작한 작업이 나중 작업보다 늦게라도 먼저 성공하면 그것을 채택한다', async () => {
    const first = createControlledTask();
    const second = createControlledTask();
    const result = runHedged({ tasks: [first.task, second.task], staggerMs: STAGGER_MS });

    await vi.advanceTimersByTimeAsync(STAGGER_MS);
    expect(second.isStarted()).toBe(true);

    first.resolve('a');
    await expect(result).resolves.toBe('a');
    expect(second.isAborted()).toBe(true);
  });

  it('모든 작업이 실패하면 reject하고, 실패 즉시 다음을 시작해 끝까지 시도한다', async () => {
    const tasks = [createControlledTask(), createControlledTask(), createControlledTask()];
    const result = runHedged({ tasks: tasks.map((item) => item.task), staggerMs: STAGGER_MS });
    const assertion = expect(result).rejects.toThrow();

    tasks[0]!.reject(new Error('1'));
    await vi.advanceTimersByTimeAsync(0);
    tasks[1]!.reject(new Error('2'));
    await vi.advanceTimersByTimeAsync(0);
    expect(tasks[2]!.isStarted()).toBe(true);
    tasks[2]!.reject(new Error('3'));

    await assertion;
  });

  it('stagger로 여러 작업이 진행 중일 때 모두 실패해야 reject한다', async () => {
    const first = createControlledTask();
    const second = createControlledTask();
    const result = runHedged({ tasks: [first.task, second.task], staggerMs: STAGGER_MS });
    let isSettled = false;

    result.catch(() => undefined).finally(() => {
      isSettled = true;
    });

    await vi.advanceTimersByTimeAsync(STAGGER_MS);
    second.reject(new Error('2'));
    await vi.advanceTimersByTimeAsync(0);
    expect(isSettled).toBe(false);

    first.reject(new Error('1'));
    await expect(result).rejects.toThrow();
  });

  it('작업이 없으면 reject한다', async () => {
    await expect(runHedged<string>({ tasks: [], staggerMs: STAGGER_MS })).rejects.toThrow();
  });

  it('작업이 동기적으로 throw해도 실패로 처리하고 다음 작업을 시작한다', async () => {
    const second = createControlledTask();
    const result = runHedged({
      tasks: [
        () => {
          throw new Error('동기 오류');
        },
        second.task,
      ],
      staggerMs: STAGGER_MS,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(second.isStarted()).toBe(true);
    second.resolve('b');
    await expect(result).resolves.toBe('b');
  });
});
