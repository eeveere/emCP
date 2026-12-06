import type { AsyncResult } from '../result/index.js';
export declare class KeyedLock<Key = string> {
    private readonly queues;
    get activeKeyCount(): number;
    runExclusive<T>(key: Key, operation: () => Promise<T>): Promise<T>;
    runExclusiveResult<T, E = Error>(key: Key, operation: () => AsyncResult<T, E>): AsyncResult<T, E>;
}
export declare function withKeyedLock<Key, T>(lock: KeyedLock<Key>, key: Key, operation: () => Promise<T>): Promise<T>;
//# sourceMappingURL=locks.d.ts.map