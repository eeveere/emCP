export class KeyedLock {
    queues = new Map();
    get activeKeyCount() {
        return this.queues.size;
    }
    async runExclusive(key, operation) {
        const previous = this.queues.get(key)?.tail ?? Promise.resolve();
        let release;
        const current = new Promise((resolve) => {
            release = resolve;
        });
        this.queues.set(key, { tail: current });
        await previous;
        try {
            return await operation();
        }
        finally {
            release?.();
            if (this.queues.get(key)?.tail === current)
                this.queues.delete(key);
        }
    }
    runExclusiveResult(key, operation) {
        return this.runExclusive(key, operation);
    }
}
export function withKeyedLock(lock, key, operation) {
    return lock.runExclusive(key, operation);
}
//# sourceMappingURL=locks.js.map