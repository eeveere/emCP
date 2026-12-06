import { ApplicationError } from '../result/index.js';
export class GraphValidationError extends ApplicationError {
    constructor(message, code, details) {
        super(message, code, details);
        this.name = 'GraphValidationError';
    }
}
export class DuplicateGraphNodeError extends GraphValidationError {
    nodeId;
    constructor(nodeId) {
        super(`Graph node ${JSON.stringify(nodeId)} is declared more than once`, 'graph.duplicate-node', {
            nodeId,
        });
        this.nodeId = nodeId;
        this.name = 'DuplicateGraphNodeError';
    }
}
export class MissingGraphDependencyError extends GraphValidationError {
    nodeId;
    dependencyId;
    constructor(nodeId, dependencyId) {
        super(`Graph node ${JSON.stringify(nodeId)} depends on missing node ${JSON.stringify(dependencyId)}`, 'graph.missing-dependency', { nodeId, dependencyId });
        this.nodeId = nodeId;
        this.dependencyId = dependencyId;
        this.name = 'MissingGraphDependencyError';
    }
}
export class GraphCycleError extends GraphValidationError {
    cycle;
    constructor(cycle) {
        super(`Graph contains a cycle: ${cycle.join(' -> ')}`, 'graph.cycle', {
            cycle: [...cycle],
        });
        this.cycle = cycle;
        this.name = 'GraphCycleError';
    }
}
//# sourceMappingURL=errors.js.map