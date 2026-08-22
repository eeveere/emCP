import { ApplicationError } from '../result/index.js';

export class GraphValidationError extends ApplicationError {
  public constructor(message: string, code: string, details?: Record<string, string | string[]>) {
    super(message, code, details);
    this.name = 'GraphValidationError';
  }
}

export class DuplicateGraphNodeError extends GraphValidationError {
  public constructor(public readonly nodeId: string) {
    super(
      `Graph node ${JSON.stringify(nodeId)} is declared more than once`,
      'graph.duplicate-node',
      {
        nodeId,
      },
    );
    this.name = 'DuplicateGraphNodeError';
  }
}

export class MissingGraphDependencyError extends GraphValidationError {
  public constructor(
    public readonly nodeId: string,
    public readonly dependencyId: string,
  ) {
    super(
      `Graph node ${JSON.stringify(nodeId)} depends on missing node ${JSON.stringify(dependencyId)}`,
      'graph.missing-dependency',
      { nodeId, dependencyId },
    );
    this.name = 'MissingGraphDependencyError';
  }
}

export class GraphCycleError extends GraphValidationError {
  public constructor(public readonly cycle: readonly string[]) {
    super(`Graph contains a cycle: ${cycle.join(' -> ')}`, 'graph.cycle', {
      cycle: [...cycle],
    });
    this.name = 'GraphCycleError';
  }
}
