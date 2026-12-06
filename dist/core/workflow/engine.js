import { setImmediate } from 'node:timers';
import { asError, err, failure, ok } from '../result/index.js';
import { InvalidWorkflowTaskOutputError, InvalidWorkflowTaskResultError, InvalidWorkflowInputError, UndeclaredWorkflowOutputError, WorkflowAbortedError, WorkflowHookError, WorkflowInputConflictError, } from './errors.js';
import { KeyedLock } from './locks.js';
import { validateWorkflow } from './validate.js';
function dataFromMap(values) {
    const output = Object.create(null);
    for (const [key, value] of values)
        output[key] = value;
    return Object.freeze(output);
}
function dataFromRecord(values) {
    const output = Object.create(null);
    for (const key of Object.keys(values))
        output[key] = values[key];
    return Object.freeze(output);
}
function cloneSubscriberFallback(value, seen) {
    try {
        if (value === null || typeof value !== 'object') {
            return typeof value === 'function' || typeof value === 'symbol' ? String(value) : value;
        }
        const existing = seen.get(value);
        if (existing !== undefined)
            return existing;
        if (value instanceof Date)
            return new Date(value.getTime());
        if (value instanceof RegExp)
            return new RegExp(value.source, value.flags);
        if (value instanceof ArrayBuffer)
            return value.slice(0);
        if (ArrayBuffer.isView(value))
            return structuredClone(value);
        if (value instanceof Error) {
            const prototype = Object.getPrototypeOf(value);
            const copy = Object.create(prototype);
            seen.set(value, copy);
            for (const key of Reflect.ownKeys(value)) {
                let descriptor;
                let entry;
                try {
                    descriptor = Object.getOwnPropertyDescriptor(value, key);
                    entry = Reflect.get(value, key);
                }
                catch {
                    entry = '[unavailable]';
                }
                try {
                    Object.defineProperty(copy, key, {
                        configurable: true,
                        enumerable: descriptor?.enumerable ?? false,
                        value: cloneSubscriberFallback(entry, seen),
                        writable: true,
                    });
                }
                catch {
                    // A hostile property must not prevent subscribers from receiving the event.
                }
            }
            return copy;
        }
        if (Array.isArray(value)) {
            const copy = [];
            seen.set(value, copy);
            for (const entry of value)
                copy.push(cloneSubscriberFallback(entry, seen));
            return copy;
        }
        if (value instanceof Map) {
            const copy = new Map();
            seen.set(value, copy);
            for (const [key, entry] of value) {
                copy.set(cloneSubscriberFallback(key, seen), cloneSubscriberFallback(entry, seen));
            }
            return copy;
        }
        if (value instanceof Set) {
            const copy = new Set();
            seen.set(value, copy);
            for (const entry of value)
                copy.add(cloneSubscriberFallback(entry, seen));
            return copy;
        }
        const copy = Object.create(null);
        seen.set(value, copy);
        for (const key of Object.keys(value)) {
            try {
                copy[key] = cloneSubscriberFallback(value[key], seen);
            }
            catch {
                copy[key] = '[unavailable]';
            }
        }
        return copy;
    }
    catch {
        return '[unavailable]';
    }
}
function cloneForSubscriber(value) {
    return cloneSubscriberFallback(value, new WeakMap());
}
function isResult(value) {
    if (typeof value !== 'object' || value === null || !('ok' in value))
        return false;
    const candidate = value;
    return candidate.ok === true
        ? 'value' in candidate
        : candidate.ok === false && 'error' in candidate;
}
function normalizeTaskOutput(task, value) {
    if (value === undefined)
        return ok(Object.freeze(Object.create(null)));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return err(new InvalidWorkflowTaskOutputError(task.id));
    }
    const declared = new Set(task.outputs ?? []);
    for (const outputName of Object.keys(value)) {
        if (!declared.has(outputName)) {
            return err(new UndeclaredWorkflowOutputError(task.id, outputName));
        }
    }
    return ok(dataFromRecord(value));
}
async function invokeHooks(hooks, event) {
    for (const hook of hooks) {
        if (!hook)
            continue;
        try {
            await hook(event);
        }
        catch (error) {
            return asError(error);
        }
    }
    return undefined;
}
export class WorkflowEngine {
    definition;
    options;
    subscribers = new Set();
    lock;
    constructor(definition, options = {}) {
        this.definition = definition;
        this.options = options;
        for (const subscriber of options.subscribers ?? [])
            this.subscribers.add(subscriber);
        this.lock = options.lock ?? new KeyedLock();
    }
    subscribe(subscriber) {
        this.subscribers.add(subscriber);
        return () => this.subscribers.delete(subscriber);
    }
    async run(input = Object.freeze(Object.create(null)), runOptions = {}) {
        const validated = validateWorkflow(this.definition);
        if (!validated.ok)
            return validated;
        const workflowId = this.definition.id ?? 'workflow';
        const values = new Map();
        try {
            for (const key of Object.keys(input)) {
                if (validated.value.declaredOutputs.has(key)) {
                    return err(new WorkflowInputConflictError(key));
                }
                values.set(key, input[key]);
            }
        }
        catch (error) {
            return err(new InvalidWorkflowInputError({ cause: asError(error) }));
        }
        if (runOptions.signal?.aborted)
            return err(new WorkflowAbortedError());
        this.notify({ type: 'workflow-started', workflowId });
        const completedTaskIds = [];
        const producedOutputs = new Map();
        for (const layer of validated.value.layers) {
            if (runOptions.signal?.aborted) {
                const error = new WorkflowAbortedError();
                this.notify({ type: 'workflow-failed', workflowId, error });
                return err(error);
            }
            const snapshot = new Map(values);
            const completions = await Promise.all(layer.map((taskId) => this.executeTask(validated.value, taskId, snapshot, workflowId, runOptions.signal)));
            const failureResult = completions.find((completion) => !completion.ok);
            if (failureResult) {
                this.notify({ type: 'workflow-failed', workflowId, error: failureResult.error });
                return failureResult;
            }
            for (const completion of completions) {
                if (!completion.ok)
                    continue;
                completedTaskIds.push(completion.value.taskId);
                for (const [key, value] of Object.entries(completion.value.output)) {
                    values.set(key, value);
                    producedOutputs.set(key, value);
                }
            }
        }
        const result = {
            workflowId,
            outputs: dataFromMap(producedOutputs),
            values: dataFromMap(values),
            completedTaskIds: Object.freeze([...completedTaskIds]),
        };
        this.notify({
            type: 'workflow-succeeded',
            workflowId,
            completedTaskIds: result.completedTaskIds,
        });
        return ok(result);
    }
    async executeTask(validated, taskId, values, workflowId, signal) {
        const task = validated.tasks.get(taskId);
        if (!task)
            return failure(new Error(`Validated workflow omitted task ${taskId}`));
        const snapshot = dataFromMap(values);
        const context = Object.freeze({
            workflowId,
            taskId,
            ...(signal ? { signal } : {}),
            values: snapshot,
            get: (name, fallback) => (values.has(name) ? values.get(name) : fallback),
            has: (name) => values.has(name),
        });
        let lockKey;
        try {
            lockKey = typeof task.lockKey === 'function' ? await task.lockKey(context) : task.lockKey;
        }
        catch (error) {
            return this.finishTaskError(task, workflowId, snapshot, asError(error));
        }
        const execute = () => this.invokeTask(task, context, snapshot, workflowId);
        return lockKey === undefined ? execute() : this.lock.runExclusiveResult(lockKey, execute);
    }
    async invokeTask(task, context, values, workflowId) {
        if (context.signal?.aborted) {
            return this.finishTaskError(task, workflowId, values, new WorkflowAbortedError());
        }
        this.notify({ type: 'task-started', workflowId, taskId: task.id });
        let taskResult;
        try {
            taskResult = await task.run(context);
        }
        catch (error) {
            return this.finishTaskError(task, workflowId, values, asError(error));
        }
        try {
            if (!isResult(taskResult)) {
                return await this.finishTaskError(task, workflowId, values, new InvalidWorkflowTaskResultError(task.id));
            }
            if (!taskResult.ok) {
                return await this.finishTaskError(task, workflowId, values, asError(taskResult.error));
            }
        }
        catch (error) {
            return this.finishTaskError(task, workflowId, values, new InvalidWorkflowTaskResultError(task.id, { cause: asError(error) }));
        }
        let normalized;
        try {
            normalized = normalizeTaskOutput(task, taskResult.value);
        }
        catch (error) {
            normalized = err(new InvalidWorkflowTaskOutputError(task.id, { cause: asError(error) }));
        }
        if (!normalized.ok) {
            return this.finishTaskError(task, workflowId, values, normalized.error);
        }
        const event = {
            workflowId,
            taskId: task.id,
            output: normalized.value,
            values,
        };
        const hookError = await invokeHooks(this.successHooks(task, validatedHooks(this.definition.hooks), validatedHooks(this.options.hooks)), event);
        if (hookError) {
            return this.finishTaskError(task, workflowId, values, new WorkflowHookError(task.id, 'onSuccess', { cause: hookError }));
        }
        this.notify({ type: 'task-succeeded', ...event });
        return ok({ taskId: task.id, output: normalized.value });
    }
    async finishTaskError(task, workflowId, values, error) {
        const event = { workflowId, taskId: task.id, error, values };
        const hookError = await invokeHooks(this.errorHooks(task, validatedHooks(this.definition.hooks), validatedHooks(this.options.hooks)), event);
        const finalError = hookError
            ? new WorkflowHookError(task.id, 'onError', { cause: hookError })
            : error;
        this.notify({ type: 'task-failed', ...event, error: finalError });
        return err(finalError);
    }
    successHooks(task, definitionHooks, optionHooks) {
        return [task.onSuccess, definitionHooks.onSuccess, optionHooks.onSuccess];
    }
    errorHooks(task, definitionHooks, optionHooks) {
        return [task.onError, definitionHooks.onError, optionHooks.onError];
    }
    notify(event) {
        const frozen = Object.freeze(event);
        for (const subscriber of this.subscribers) {
            const detached = Object.freeze(cloneForSubscriber(frozen));
            setImmediate(() => {
                try {
                    void Promise.resolve(subscriber(detached)).catch(() => undefined);
                }
                catch {
                    // Subscribers are observational and cannot affect workflow execution.
                }
            });
        }
    }
}
function validatedHooks(hooks) {
    return hooks ?? {};
}
export function defineWorkflow(definition) {
    return definition;
}
export function runWorkflow(definition, input, options) {
    const engineOptions = {
        ...(options?.hooks ? { hooks: options.hooks } : {}),
        ...(options?.subscribers ? { subscribers: options.subscribers } : {}),
        ...(options?.lock ? { lock: options.lock } : {}),
    };
    const runOptions = options?.signal ? { signal: options.signal } : {};
    return new WorkflowEngine(definition, engineOptions).run(input, runOptions);
}
//# sourceMappingURL=engine.js.map