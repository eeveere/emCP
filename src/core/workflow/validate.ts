import {
  createDirectedGraph,
  DuplicateGraphNodeError,
  GraphCycleError,
  MissingGraphDependencyError,
  topologicalLayers,
} from '../graph/index.js';
import { err, ok, type Result } from '../result/index.js';
import {
  DuplicateWorkflowOutputError,
  DuplicateWorkflowTaskError,
  MissingWorkflowDependencyError,
  WorkflowCycleError,
} from './errors.js';
import type { ValidatedWorkflow, WorkflowDefinition, WorkflowTask } from './types.js';

export function validateWorkflow(definition: WorkflowDefinition): Result<ValidatedWorkflow> {
  const tasks = new Map<string, WorkflowTask>();
  const declaredOutputs = new Map<string, string>();
  for (const task of definition.tasks) {
    if (tasks.has(task.id)) return err(new DuplicateWorkflowTaskError(task.id));
    tasks.set(task.id, task);
    const localOutputs = new Set<string>();
    for (const outputName of task.outputs ?? []) {
      if (localOutputs.has(outputName)) {
        return err(new DuplicateWorkflowOutputError(outputName, [task.id, task.id]));
      }
      localOutputs.add(outputName);
      const owner = declaredOutputs.get(outputName);
      if (owner !== undefined) {
        return err(new DuplicateWorkflowOutputError(outputName, [owner, task.id]));
      }
      declaredOutputs.set(outputName, task.id);
    }
  }

  const graph = createDirectedGraph(
    definition.tasks.map((task) => ({
      id: task.id,
      ...(task.dependencies ? { dependencies: task.dependencies } : {}),
    })),
  );
  if (!graph.ok) {
    if (graph.error instanceof DuplicateGraphNodeError) {
      return err(new DuplicateWorkflowTaskError(graph.error.nodeId));
    }
    if (graph.error instanceof MissingGraphDependencyError) {
      return err(new MissingWorkflowDependencyError(graph.error.nodeId, graph.error.dependencyId));
    }
    if (graph.error instanceof GraphCycleError) {
      return err(new WorkflowCycleError(graph.error.cycle));
    }
    return graph;
  }
  return ok({
    definition,
    tasks,
    layers: topologicalLayers(graph.value),
    declaredOutputs,
  });
}
