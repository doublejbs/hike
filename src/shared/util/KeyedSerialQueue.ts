const ignoreResult = (): void => undefined;

/**
 * 키별 직렬 실행 큐: 같은 키의 작업은 앞 작업이 끝난 뒤(성공·실패 무관) 호출 순서대로 실행하고, 다른 키는 서로 기다리지 않는다.
 * 예: 같은 계획 id의 파일 쓰기·삭제를 순서대로 처리해 늦게 끝난 오래된 쓰기가 최신 내용을 덮어쓰지 않게 한다.
 */
export class KeyedSerialQueue {
  /** 키별 마지막 작업의 완료 신호 (항상 성공으로 끝난다) */
  private readonly tails = new Map<string, Promise<void>>();

  run = async <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(task);
    const tail = result.then(ignoreResult, ignoreResult);

    this.tails.set(key, tail);

    try {
      return await result;
    } finally {
      // 뒤에 줄 선 작업이 없으면 키를 지워 맵이 커지지 않게 한다
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    }
  };
}
