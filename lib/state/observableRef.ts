export interface ObservableRef<T> {
  current: T;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => T;
}

export function createObservableRef<T>(initial: T): ObservableRef<T> {
  let value = initial;
  const listeners = new Set<() => void>();

  return {
    get current() {
      return value;
    },
    set current(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return value;
    },
  };
}
