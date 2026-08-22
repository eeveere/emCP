import { setImmediate } from 'node:timers';
import { asError, err, failure, ok, type AsyncResult, type Result } from '../result/index.js';
import {
  InvalidWorkflowTaskOutputError,
  InvalidWorkflowTaskResultError,
  InvalidWorkflowInputError,
  UndeclaredWorkflowOutputError,
  WorkflowAbortedError,
  WorkflowHookError,
  WorkflowInputConflictError,
} from './errors.js';
import { KeyedLock } from './locks.js';
import type {
  ValidatedWorkflow,
  WorkflowData,
  WorkflowDefinition,
  WorkflowEngineOptions,
  WorkflowErrorHook,
  WorkflowEvent,
  WorkflowHooks,
  WorkflowRunOptions,
  WorkflowRunResult,
  WorkflowSubscriber,
  WorkflowSuccessHook,
  WorkflowTask,
  WorkflowTaskContext,
  WorkflowTaskFailure,
  WorkflowTaskSuccess,
} from './types.js';
import { validateWorkflow } from './validate.js';

interface TaskCompletion {
  taskId: string;
  output: WorkflowData;
}

function dataFromMap(values: ReadonlyMap<string, unknown>): WorkflowData {
  const output = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of values) output[key] = value;
  return Object.freeze(output);
}

function dataFromRecord(values: WorkflowData): WorkflowData {
  const output = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(values)) output[key] = values[key];
  return Object.freeze(output);
}

function cloneSubscriberFallback(value: unknown, seen: WeakMap<object, unknown>): unknown {
  try {
    if (value === null || typeof value !== 'object') {
      return typeof value === 'function' || typeof value === 'symbol' ? String(value) : value;
    }
    const existing = seen.get(value);
    if (existing !== undefined) return existing;
    if (value instanceof Date) return new Date(value.getTime());
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (value instanceof ArrayBuffer) return value.slice(0);
    if (ArrayBuffer.isView(value)) return structuredClone(value);
    if (value instanceof Error) {
      const prototype = Object.getPrototypeOf(value) as object | null;
      const copy = Object.create(prototype) as Error;
      seen.set(value, copy);
      for (const key of Reflect.ownKeys(value)) {
        let descriptor: PropertyDescriptor | undefined;
        let entry: unknown;
        try {
          descriptor = Object.getOwnPropertyDescriptor(value, key);
          entry = Reflect.get(value, key);
        } catch {
          entry = '[unavailable]';
        }
        try {
          Object.defineProperty(copy, key, {
            configurable: true,
            enumerable: descriptor?.enumerable ?? false,
            value: cloneSubscriberFallback(entry, seen),
            writable: true,
          });
        } catch {
          // A hostile property must not prevent subscribers from receiving the event.
        }
      }
      return copy;
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      seen.set(value, copy);
      for (const entry of value) copy.push(cloneSubscriberFallback(entry, seen));
      return copy;
    }
    if (value instanceof Map) {
      const copy = new Map<unknown, unknown>();
      seen.set(value, copy);
      for (const [key, entry] of value) {
        copy.set(cloneSubscriberFallback(key, seen), cloneSubscriberFallback(entry, seen));
      }
      return copy;
    }
    if (value instanceof Set) {
      const copy = new Set<unknown>();
      seen.set(value, copy);
      for (const entry of value) copy.add(cloneSubscriberFallback(entry, seen));
      return copy;
    }
    const copy = Object.create(null) as Record<string, unknown>;
    seen.set(value, copy);
    for (const key of Object.keys(value)) {
      try {
        copy[key] = cloneSubscriberFallback((value as Record<string, unknown>)[key], seen);
      } catch {
        copy[key] = '[unavailable]';
      }
    }
    return copy;
  } catch {
    return '[unavailable]';
  }
}

function cloneForSubscriber<T>(value: T): T {
  return cloneSubscriberFallback(value, new WeakMap<object, unknown>()) as T;
}

function isResult(value: unknown): value is Result<unknown> {
  if (typeof value !== 'object' || value === null || !('ok' in value)) return false;
  const candidate = value as { ok: unknown; value?: unknown; error?: unknown };
  return candidate.ok === true
    ? 'value' in candidate
    : candidate.ok === false && 'error' in candidate;
}

function normalizeTaskOutput(task: WorkflowTask, value: unknown): Result<WorkflowData> {
  if (value === undefined) return ok(Object.freeze(Object.create(null) as Record<string, unknown>));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return err(new InvalidWorkflowTaskOutputError(task.id));
  }
  const declared = new Set(task.outputs ?? []);
  for (const outputName of Object.keys(value)) {
    if (!declared.has(outputName)) {
      return err(new UndeclaredWorkflowOutputError(task.id, outputName));
    }
  }
  return ok(dataFromRecord(value as WorkflowData));
}

async function invokeHooks<T>(
  hooks: readonly (((event: T) => Promise<void> | void) | undefined)[],
  event: T,
): Promise<Error | undefined> {
  for (const hook of hooks) {
    if (!hook) continue;
    try {
      await hook(event);
    } catch (error) {
      return asError(error);
    }
  }
  return undefined;
}

export class WorkflowEngine {
  private readonly subscribers = new Set<WorkflowSubscriber>();
  private readonly lock: KeyedLock;

  public constructor(
    private readonly definition: WorkflowDefinition,
    private readonly options: WorkflowEngineOptions = {},
  ) {
    for (const subscriber of options.subscribers ?? []) this.subscribers.add(subscriber);
    this.lock = options.lock ?? new KeyedLock();
  }

  public subscribe(subscriber: WorkflowSubscriber): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  public async run(
    input: WorkflowData = Object.freeze(Object.create(null) as Record<string, unknown>),
    runOptions: WorkflowRunOptions = {},
  ): AsyncResult<WorkflowRunResult> {
    const validated = validateWorkflow(this.definition);
    if (!validated.ok) return validated;
    const workflowId = this.definition.id ?? 'workflow';
    const values = new Map<string, unknown>();
    try {
      for (const key of Object.keys(input)) {
        if (validated.value.declaredOutputs.has(key)) {
          return err(new WorkflowInputConflictError(key));
        }
        values.set(key, input[key]);
      }
    } catch (error) {
      return err(new InvalidWorkflowInputError({ cause: asError(error) }));
    }
    if (runOptions.signal?.aborted) return err(new WorkflowAbortedError());

    this.notify({ type: 'workflow-started', workflowId });
    const completedTaskIds: string[] = [];
    const producedOutputs = new Map<string, unknown>();
    for (const layer of validated.value.layers) {
      if (runOptions.signal?.aborted) {
        const error = new WorkflowAbortedError();
        this.notify({ type: 'workflow-failed', workflowId, error });
        return err(error);
      }
      const snapshot = new Map(values);
      const completions = await Promise.all(
        layer.map((taskId) =>
          this.executeTask(validated.value, taskId, snapshot, workflowId, runOptions.signal),
        ),
      );
      const failureResult = completions.find((completion) => !completion.ok);
      if (failureResult) {
        this.notify({ type: 'workflow-failed', workflowId, error: failureResult.error });
        return failureResult;
      }
      for (const completion of completions) {
        if (!completion.ok) continue;
        completedTaskIds.push(completion.value.taskId);
        for (const [key, value] of Object.entries(completion.value.output)) {
          values.set(key, value);
          producedOutputs.set(key, value);
        }
      }
    }
    const result: WorkflowRunResult = {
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

  private async executeTask(
    validated: ValidatedWorkflow,
    taskId: string,
    values: ReadonlyMap<string, unknown>,
    workflowId: string,
    signal?: AbortSignal,
  ): AsyncResult<TaskCompletion> {
    const task = validated.tasks.get(taskId);
    if (!task) return failure(new Error(`Validated workflow omitted task ${taskId}`));
    const snapshot = dataFromMap(values);
    const context: WorkflowTaskContext = Object.freeze({
      workflowId,
      taskId,
      ...(signal ? { signal } : {}),
      values: snapshot,
      get: <T = unknown>(name: string, fallback?: T): T | undefined =>
        (values.has(name) ? values.get(name) : fallback) as T | undefined,
      has: (name: string): boolean => values.has(name),
    });

    let lockKey: string | undefined;
    try {
      lockKey = typeof task.lockKey === 'function' ? await task.lockKey(context) : task.lockKey;
    } catch (error) {
      return this.finishTaskError(task, workflowId, snapshot, asError(error));
    }
    const execute = (): AsyncResult<TaskCompletion> =>
      this.invokeTask(task, context, snapshot, workflowId);
    return lockKey === undefined ? execute() : this.lock.runExclusiveResult(lockKey, execute);
  }

  private async invokeTask(
    task: WorkflowTask,
    context: WorkflowTaskContext,
    values: WorkflowData,
    workflowId: string,
  ): AsyncResult<TaskCompletion> {
    if (context.signal?.aborted) {
      return this.finishTaskError(task, workflowId, values, new WorkflowAbortedError());
    }
    this.notify({ type: 'task-started', workflowId, taskId: task.id });
    let taskResult: unknown;
    try {
      taskResult = await task.run(context);
    } catch (error) {
      return this.finishTaskError(task, workflowId, values, asError(error));
    }
    try {
      if (!isResult(taskResult)) {
        return await this.finishTaskError(
          task,
          workflowId,
          values,
          new InvalidWorkflowTaskResultError(task.id),
        );
      }
      if (!taskResult.ok) {
        return await this.finishTaskError(task, workflowId, values, asError(taskResult.error));
      }
    } catch (error) {
      return this.finishTaskError(
        task,
        workflowId,
        values,
        new InvalidWorkflowTaskResultError(task.id, { cause: asError(error) }),
      );
    }
    let normalized: Result<WorkflowData>;
    try {
      normalized = normalizeTaskOutput(task, taskResult.value);
    } catch (error) {
      normalized = err(new InvalidWorkflowTaskOutputError(task.id, { cause: asError(error) }));
    }
    if (!normalized.ok) {
      return this.finishTaskError(task, workflowId, values, normalized.error);
    }

    const event: WorkflowTaskSuccess = {
      workflowId,
      taskId: task.id,
      output: normalized.value,
      values,
    };
    const hookError = await invokeHooks<WorkflowTaskSuccess>(
      this.successHooks(
        task,
        validatedHooks(this.definition.hooks),
        validatedHooks(this.options.hooks),
      ),
      event,
    );
    if (hookError) {
      return this.finishTaskError(
        task,
        workflowId,
        values,
        new WorkflowHookError(task.id, 'onSuccess', { cause: hookError }),
      );
    }
    this.notify({ type: 'task-succeeded', ...event });
    return ok({ taskId: task.id, output: normalized.value });
  }

  private async finishTaskError(
    task: WorkflowTask,
    workflowId: string,
    values: WorkflowData,
    error: Error,
  ): AsyncResult<TaskCompletion> {
    const event: WorkflowTaskFailure = { workflowId, taskId: task.id, error, values };
    const hookError = await invokeHooks<WorkflowTaskFailure>(
      this.errorHooks(
        task,
        validatedHooks(this.definition.hooks),
        validatedHooks(this.options.hooks),
      ),
      event,
    );
    const finalError = hookError
      ? new WorkflowHookError(task.id, 'onError', { cause: hookError })
      : error;
    this.notify({ type: 'task-failed', ...event, error: finalError });
    return err(finalError);
  }

  private successHooks(
    task: WorkflowTask,
    definitionHooks: WorkflowHooks,
    optionHooks: WorkflowHooks,
  ): readonly (WorkflowSuccessHook | undefined)[] {
    return [task.onSuccess, definitionHooks.onSuccess, optionHooks.onSuccess];
  }

  private errorHooks(
    task: WorkflowTask,
    definitionHooks: WorkflowHooks,
    optionHooks: WorkflowHooks,
  ): readonly (WorkflowErrorHook | undefined)[] {
    return [task.onError, definitionHooks.onError, optionHooks.onError];
  }

  private notify(event: WorkflowEvent): void {
    const frozen = Object.freeze(event);
    for (const subscriber of this.subscribers) {
      const detached = Object.freeze(cloneForSubscriber(frozen));
      setImmediate(() => {
        try {
          void Promise.resolve(subscriber(detached)).catch(() => undefined);
        } catch {
          // Subscribers are observational and cannot affect workflow execution.
        }
      });
    }
  }
}

function validatedHooks(hooks: WorkflowHooks | undefined): WorkflowHooks {
  return hooks ?? {};
}

export function defineWorkflow(definition: WorkflowDefinition): WorkflowDefinition {
  return definition;
}

export function runWorkflow(
  definition: WorkflowDefinition,
  input?: WorkflowData,
  options?: WorkflowEngineOptions & WorkflowRunOptions,
): AsyncResult<WorkflowRunResult> {
  const engineOptions: WorkflowEngineOptions = {
    ...(options?.hooks ? { hooks: options.hooks } : {}),
    ...(options?.subscribers ? { subscribers: options.subscribers } : {}),
    ...(options?.lock ? { lock: options.lock } : {}),
  };
  const runOptions: WorkflowRunOptions = options?.signal ? { signal: options.signal } : {};
  return new WorkflowEngine(definition, engineOptions).run(input, runOptions);
}
