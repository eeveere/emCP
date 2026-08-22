import { ApplicationError } from '../result/index.js';

export class WorkflowValidationError extends ApplicationError {
  public constructor(message: string, code: string, details?: Record<string, string | string[]>) {
    super(message, code, details);
    this.name = 'WorkflowValidationError';
  }
}

export class DuplicateWorkflowTaskError extends WorkflowValidationError {
  public constructor(public readonly taskId: string) {
    super(
      `Workflow task ${JSON.stringify(taskId)} is declared more than once`,
      'workflow.duplicate-task',
      {
        taskId,
      },
    );
    this.name = 'DuplicateWorkflowTaskError';
  }
}

export class MissingWorkflowDependencyError extends WorkflowValidationError {
  public constructor(
    public readonly taskId: string,
    public readonly dependencyId: string,
  ) {
    super(
      `Workflow task ${JSON.stringify(taskId)} depends on missing task ${JSON.stringify(dependencyId)}`,
      'workflow.missing-dependency',
      { taskId, dependencyId },
    );
    this.name = 'MissingWorkflowDependencyError';
  }
}

export class WorkflowCycleError extends WorkflowValidationError {
  public constructor(public readonly cycle: readonly string[]) {
    super(`Workflow contains a cycle: ${cycle.join(' -> ')}`, 'workflow.cycle', {
      cycle: [...cycle],
    });
    this.name = 'WorkflowCycleError';
  }
}

export class DuplicateWorkflowOutputError extends WorkflowValidationError {
  public constructor(
    public readonly outputName: string,
    public readonly taskIds: readonly string[],
  ) {
    super(
      `Workflow output ${JSON.stringify(outputName)} is declared more than once`,
      'workflow.duplicate-output',
      { outputName, taskIds: [...taskIds] },
    );
    this.name = 'DuplicateWorkflowOutputError';
  }
}

export class UndeclaredWorkflowOutputError extends ApplicationError {
  public constructor(
    public readonly taskId: string,
    public readonly outputName: string,
  ) {
    super(
      `Workflow task ${JSON.stringify(taskId)} returned undeclared output ${JSON.stringify(outputName)}`,
      'workflow.undeclared-output',
      { taskId, outputName },
    );
    this.name = 'UndeclaredWorkflowOutputError';
  }
}

export class InvalidWorkflowTaskOutputError extends ApplicationError {
  public constructor(
    public readonly taskId: string,
    options?: ErrorOptions,
  ) {
    super(
      `Workflow task ${JSON.stringify(taskId)} must return an object or undefined on success`,
      'workflow.invalid-task-output',
      { taskId },
      options,
    );
    this.name = 'InvalidWorkflowTaskOutputError';
  }
}

export class InvalidWorkflowTaskResultError extends ApplicationError {
  public constructor(
    public readonly taskId: string,
    options?: ErrorOptions,
  ) {
    super(
      `Workflow task ${JSON.stringify(taskId)} did not return a valid Result`,
      'workflow.invalid-task-result',
      { taskId },
      options,
    );
    this.name = 'InvalidWorkflowTaskResultError';
  }
}

export class InvalidWorkflowInputError extends ApplicationError {
  public constructor(options?: ErrorOptions) {
    super('Workflow input could not be read safely', 'workflow.invalid-input', undefined, options);
    this.name = 'InvalidWorkflowInputError';
  }
}

export class WorkflowHookError extends ApplicationError {
  public constructor(
    public readonly taskId: string,
    public readonly hook: 'onError' | 'onSuccess',
    options?: ErrorOptions,
  ) {
    super(
      `Workflow ${hook} hook failed for task ${JSON.stringify(taskId)}`,
      'workflow.hook-failed',
      { taskId, hook },
      options,
    );
    this.name = 'WorkflowHookError';
  }
}

export class WorkflowAbortedError extends ApplicationError {
  public constructor() {
    super('Workflow execution was aborted', 'workflow.aborted');
    this.name = 'WorkflowAbortedError';
  }
}

export class WorkflowInputConflictError extends ApplicationError {
  public constructor(public readonly outputName: string) {
    super(
      `Workflow input conflicts with declared task output ${JSON.stringify(outputName)}`,
      'workflow.input-output-conflict',
      { outputName },
    );
    this.name = 'WorkflowInputConflictError';
  }
}
