import { ApplicationError } from '../result/index.js';
export declare class GraphValidationError extends ApplicationError {
    constructor(message: string, code: string, details?: Record<string, string | string[]>);
}
export declare class DuplicateGraphNodeError extends GraphValidationError {
    readonly nodeId: string;
    constructor(nodeId: string);
}
export declare class MissingGraphDependencyError extends GraphValidationError {
    readonly nodeId: string;
    readonly dependencyId: string;
    constructor(nodeId: string, dependencyId: string);
}
export declare class GraphCycleError extends GraphValidationError {
    readonly cycle: readonly string[];
    constructor(cycle: readonly string[]);
}
//# sourceMappingURL=errors.d.ts.map