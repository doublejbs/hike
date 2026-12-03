/** 같은 키의 동시 요청을 하나로 합친다. 요청이 끝나면(성공·실패 모두) 키를 비운다 */
export class InFlightRegistry<T> {
  private readonly pending = new Map<string, Promise<T>>();

  run = async (key: string, load: () => Promise<T>): Promise<T> => {
    const existing = this.pending.get(key);

    if (existing) {
      return existing;
    }

    const request = load();

    this.pending.set(key, request);

    try {
      return await request;
    } finally {
      this.pending.delete(key);
    }
  };
}
