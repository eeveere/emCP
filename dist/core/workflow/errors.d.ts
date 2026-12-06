import { ApplicationError } from '../result/index.js';
export declare class WorkflowValidationError extends ApplicationError {
    constructor(message: string, code: string, details?: Record<string, string | string[]>);
}
export declare class DuplicateWorkflowTaskError extends WorkflowValidationError {
    readonly taskId: string;
    constructor(taskId: string);
}
export declare class MissingWorkflowDependencyError extends WorkflowValidationError {
    readonly taskId: string;
    readonly dependencyId: string;
    constructor(taskId: string, dependencyId: string);
}
export declare class WorkflowCycleError extends WorkflowValidationError {
    readonly cycle: readonly string[];
    constructor(cycle: readonly string[]);
}
export declare class DuplicateWorkflowOutputError extends WorkflowValidationError {
    readonly outputName: string;
    readonly taskIds: readonly string[];
    constructor(outputName: string, taskIds: readonly string[]);
}
export declare class UndeclaredWorkflowOutputError extends ApplicationError {
    readonly taskId: string;
    readonly outputName: string;
    constructor(taskId: string, outputName: string);
}
export declare class InvalidWorkflowTaskOutputError extends ApplicationError {
    readonly taskId: string;
    constructor(taskId: string, options?: ErrorOptions);
}
export declare class InvalidWorkflowTaskResultError extends ApplicationError {
    readonly taskId: string;
    constructor(taskId: string, options?: ErrorOptions);
}
export declare class InvalidWorkflowInputError extends ApplicationError {
    constructor(options?: ErrorOptions);
}
export declare class WorkflowHookError extends ApplicationError {
    readonly taskId: string;
    readonly hook: 'onError' | 'onSuccess';
    constructor(taskId: string, hook: 'onError' | 'onSuccess', options?: ErrorOptions);
}
export declare class WorkflowAbortedError extends ApplicationError {
    constructor();
}
export declare class WorkflowInputConflictError extends ApplicationError {
    readonly outputName: string;
    constructor(outputName: string);
}
//# sourceMappingURL=errors.d.ts.map