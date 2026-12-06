import type { AsyncResult, Result } from '../result/index.js';
import type { KeyedLock } from './locks.js';
export type WorkflowData = Readonly<Record<string, unknown>>;
export type WorkflowTaskOutput = WorkflowData | undefined;
export interface WorkflowTaskContext {
    readonly workflowId: string;
    readonly taskId: string;
    readonly signal?: AbortSignal;
    readonly values: WorkflowData;
    get<T = unknown>(name: string, fallback?: T): T | undefined;
    has(name: string): boolean;
}
export interface WorkflowTaskSuccess {
    readonly workflowId: string;
    readonly taskId: string;
    readonly output: WorkflowData;
    readonly values: WorkflowData;
}
export interface WorkflowTaskFailure {
    readonly workflowId: string;
    readonly taskId: string;
    readonly error: Error;
    readonly values: WorkflowData;
}
export type WorkflowSuccessHook = (event: WorkflowTaskSuccess) => Promise<void> | void;
export type WorkflowErrorHook = (event: WorkflowTaskFailure) => Promise<void> | void;
export interface WorkflowHooks {
    onSuccess?: WorkflowSuccessHook;
    onError?: WorkflowErrorHook;
}
export type WorkflowLockKey = string | ((context: WorkflowTaskContext) => Promise<string | undefined> | string | undefined);
export interface WorkflowTask {
    id: string;
    dependencies?: readonly string[];
    outputs?: readonly string[];
    lockKey?: WorkflowLockKey;
    run(context: WorkflowTaskContext): AsyncResult<WorkflowTaskOutput> | Result<WorkflowTaskOutput>;
    onSuccess?: WorkflowSuccessHook;
    onError?: WorkflowErrorHook;
}
export interface WorkflowDefinition {
    id?: string;
    tasks: readonly WorkflowTask[];
    hooks?: WorkflowHooks;
}
export type WorkflowEvent = {
    readonly type: 'workflow-started';
    readonly workflowId: string;
} | {
    readonly type: 'task-started';
    readonly workflowId: string;
    readonly taskId: string;
} | ({
    readonly type: 'task-succeeded';
} & WorkflowTaskSuccess) | ({
    readonly type: 'task-failed';
} & WorkflowTaskFailure) | {
    readonly type: 'workflow-succeeded';
    readonly workflowId: string;
    readonly completedTaskIds: readonly string[];
} | {
    readonly type: 'workflow-failed';
    readonly workflowId: string;
    readonly error: Error;
};
export type WorkflowSubscriber = (event: WorkflowEvent) => Promise<void> | void;
export interface WorkflowRunResult {
    readonly workflowId: string;
    readonly outputs: WorkflowData;
    readonly values: WorkflowData;
    readonly completedTaskIds: readonly string[];
}
export interface WorkflowRunOptions {
    signal?: AbortSignal;
}
export interface WorkflowEngineOptions {
    hooks?: WorkflowHooks;
    subscribers?: readonly WorkflowSubscriber[];
    lock?: KeyedLock;
}
export interface ValidatedWorkflow {
    readonly definition: WorkflowDefinition;
    readonly tasks: ReadonlyMap<string, WorkflowTask>;
    readonly layers: readonly (readonly string[])[];
    readonly declaredOutputs: ReadonlyMap<string, string>;
}
//# sourceMappingURL=types.d.ts.map