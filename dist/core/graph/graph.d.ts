import { type Result } from '../result/index.js';
import type { DependencyNode, DirectedGraph } from './types.js';
export declare function createDirectedGraph(input: Iterable<DependencyNode>): Result<DirectedGraph>;
export declare function topologicalLayers(graph: DirectedGraph): readonly (readonly string[])[];
export declare function topologicalSort(input: Iterable<DependencyNode>): Result<readonly string[]>;
export declare function findGraphCycle(input: Iterable<DependencyNode>): readonly string[] | undefined;
//# sourceMappingURL=graph.d.ts.map