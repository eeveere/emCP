import type { AsyncResult } from '../result/index.js';

interface LockQueueEntry {
  tail: Promise<void>;
}

export class KeyedLock<Key = string> {
  private readonly queues = new Map<Key, LockQueueEntry>();

  public get activeKeyCount(): number {
    return this.queues.size;
  }

  public async runExclusive<T>(key: Key, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key)?.tail ?? Promise.resolve();
    let release: (() => void) | undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.queues.set(key, { tail: current });
    await previous;
    try {
      return await operation();
    } finally {
      release?.();
      if (this.queues.get(key)?.tail === current) this.queues.delete(key);
    }
  }

  public runExclusiveResult<T, E = Error>(
    key: Key,
    operation: () => AsyncResult<T, E>,
  ): AsyncResult<T, E> {
    return this.runExclusive(key, operation);
  }
}

export function withKeyedLock<Key, T>(
  lock: KeyedLock<Key>,
  key: Key,
  operation: () => Promise<T>,
): Promise<T> {
  return lock.runExclusive(key, operation);
}
