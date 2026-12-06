import { ApplicationError } from '../result/index.js';
export class WorkflowValidationError extends ApplicationError {
    constructor(message, code, details) {
        super(message, code, details);
        this.name = 'WorkflowValidationError';
    }
}
export class DuplicateWorkflowTaskError extends WorkflowValidationError {
    taskId;
    constructor(taskId) {
        super(`Workflow task ${JSON.stringify(taskId)} is declared more than once`, 'workflow.duplicate-task', {
            taskId,
        });
        this.taskId = taskId;
        this.name = 'DuplicateWorkflowTaskError';
    }
}
export class MissingWorkflowDependencyError extends WorkflowValidationError {
    taskId;
    dependencyId;
    constructor(taskId, dependencyId) {
        super(`Workflow task ${JSON.stringify(taskId)} depends on missing task ${JSON.stringify(dependencyId)}`, 'workflow.missing-dependency', { taskId, dependencyId });
        this.taskId = taskId;
        this.dependencyId = dependencyId;
        this.name = 'MissingWorkflowDependencyError';
    }
}
export class WorkflowCycleError extends WorkflowValidationError {
    cycle;
    constructor(cycle) {
        super(`Workflow contains a cycle: ${cycle.join(' -> ')}`, 'workflow.cycle', {
            cycle: [...cycle],
        });
        this.cycle = cycle;
        this.name = 'WorkflowCycleError';
    }
}
export class DuplicateWorkflowOutputError extends WorkflowValidationError {
    outputName;
    taskIds;
    constructor(outputName, taskIds) {
        super(`Workflow output ${JSON.stringify(outputName)} is declared more than once`, 'workflow.duplicate-output', { outputName, taskIds: [...taskIds] });
        this.outputName = outputName;
        this.taskIds = taskIds;
        this.name = 'DuplicateWorkflowOutputError';
    }
}
export class UndeclaredWorkflowOutputError extends ApplicationError {
    taskId;
    outputName;
    constructor(taskId, outputName) {
        super(`Workflow task ${JSON.stringify(taskId)} returned undeclared output ${JSON.stringify(outputName)}`, 'workflow.undeclared-output', { taskId, outputName });
        this.taskId = taskId;
        this.outputName = outputName;
        this.name = 'UndeclaredWorkflowOutputError';
    }
}
export class InvalidWorkflowTaskOutputError extends ApplicationError {
    taskId;
    constructor(taskId, options) {
        super(`Workflow task ${JSON.stringify(taskId)} must return an object or undefined on success`, 'workflow.invalid-task-output', { taskId }, options);
        this.taskId = taskId;
        this.name = 'InvalidWorkflowTaskOutputError';
    }
}
export class InvalidWorkflowTaskResultError extends ApplicationError {
    taskId;
    constructor(taskId, options) {
        super(`Workflow task ${JSON.stringify(taskId)} did not return a valid Result`, 'workflow.invalid-task-result', { taskId }, options);
        this.taskId = taskId;
        this.name = 'InvalidWorkflowTaskResultError';
    }
}
export class InvalidWorkflowInputError extends ApplicationError {
    constructor(options) {
        super('Workflow input could not be read safely', 'workflow.invalid-input', undefined, options);
        this.name = 'InvalidWorkflowInputError';
    }
}
export class WorkflowHookError extends ApplicationError {
    taskId;
    hook;
    constructor(taskId, hook, options) {
        super(`Workflow ${hook} hook failed for task ${JSON.stringify(taskId)}`, 'workflow.hook-failed', { taskId, hook }, options);
        this.taskId = taskId;
        this.hook = hook;
        this.name = 'WorkflowHookError';
    }
}
export class WorkflowAbortedError extends ApplicationError {
    constructor() {
        super('Workflow execution was aborted', 'workflow.aborted');
        this.name = 'WorkflowAbortedError';
    }
}
export class WorkflowInputConflictError extends ApplicationError {
    outputName;
    constructor(outputName) {
        super(`Workflow input conflicts with declared task output ${JSON.stringify(outputName)}`, 'workflow.input-output-conflict', { outputName });
        this.outputName = outputName;
        this.name = 'WorkflowInputConflictError';
    }
}
//# sourceMappingURL=errors.js.map