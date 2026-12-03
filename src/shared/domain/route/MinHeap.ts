interface HeapEntry<T> {
  value: T;
  priority: number;
}

/** 우선순위가 낮은 값부터 꺼내는 이진 힙 */
export class MinHeap<T> {
  private readonly entries: Array<HeapEntry<T>> = [];

  get size(): number {
    return this.entries.length;
  }

  push = (value: T, priority: number): void => {
    this.entries.push({ value, priority });
    this.siftUp(this.entries.length - 1);
  };

  pop = (): HeapEntry<T> | undefined => {
    const top = this.entries[0];
    const last = this.entries.pop();

    if (top === undefined || last === undefined) {
      return undefined;
    }

    if (this.entries.length > 0) {
      this.entries[0] = last;
      this.siftDown(0);
    }

    return top;
  };

  private siftUp = (startIndex: number): void => {
    const { entries } = this;
    let index = startIndex;

    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parent = entries[parentIndex]!;
      const current = entries[index]!;

      if (parent.priority <= current.priority) {
        break;
      }

      entries[parentIndex] = current;
      entries[index] = parent;
      index = parentIndex;
    }
  };

  private siftDown = (startIndex: number): void => {
    const { entries } = this;
    const length = entries.length;
    let index = startIndex;

    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;

      if (left < length && entries[left]!.priority < entries[smallest]!.priority) {
        smallest = left;
      }

      if (right < length && entries[right]!.priority < entries[smallest]!.priority) {
        smallest = right;
      }

      if (smallest === index) {
        break;
      }

      const current = entries[index]!;

      entries[index] = entries[smallest]!;
      entries[smallest] = current;
      index = smallest;
    }
  };
}
