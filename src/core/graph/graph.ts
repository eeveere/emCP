import { err, ok, type Result } from '../result/index.js';
import { DuplicateGraphNodeError, GraphCycleError, MissingGraphDependencyError } from './errors.js';
import type { DependencyNode, DirectedGraph } from './types.js';

class ReadonlySetView<T> implements ReadonlySet<T> {
  readonly #values: Set<T>;

  public constructor(values: Iterable<T>) {
    this.#values = new Set(values);
    Object.freeze(this);
  }

  public get size(): number {
    return this.#values.size;
  }

  public readonly [Symbol.toStringTag] = 'ReadonlySet';

  public has(value: T): boolean {
    return this.#values.has(value);
  }

  public entries(): SetIterator<[T, T]> {
    return this.#values.entries();
  }

  public keys(): SetIterator<T> {
    return this.#values.keys();
  }

  public values(): SetIterator<T> {
    return this.#values.values();
  }

  public [Symbol.iterator](): SetIterator<T> {
    return this.#values[Symbol.iterator]();
  }

  public forEach(
    callback: (value: T, value2: T, set: ReadonlySet<T>) => void,
    thisArgument?: unknown,
  ): void {
    for (const value of this.#values) callback.call(thisArgument, value, value, this);
  }
}

class ReadonlyMapView<K, V> implements ReadonlyMap<K, V> {
  readonly #values: Map<K, V>;

  public constructor(values: Iterable<readonly [K, V]>) {
    this.#values = new Map(values);
    Object.freeze(this);
  }

  public get size(): number {
    return this.#values.size;
  }

  public readonly [Symbol.toStringTag] = 'ReadonlyMap';

  public get(key: K): V | undefined {
    return this.#values.get(key);
  }

  public has(key: K): boolean {
    return this.#values.has(key);
  }

  public entries(): MapIterator<[K, V]> {
    return this.#values.entries();
  }

  public keys(): MapIterator<K> {
    return this.#values.keys();
  }

  public values(): MapIterator<V> {
    return this.#values.values();
  }

  public [Symbol.iterator](): MapIterator<[K, V]> {
    return this.#values[Symbol.iterator]();
  }

  public forEach(
    callback: (value: V, key: K, map: ReadonlyMap<K, V>) => void,
    thisArgument?: unknown,
  ): void {
    for (const [key, value] of this.#values) callback.call(thisArgument, value, key, this);
  }
}

interface VisitFrame {
  nodeId: string;
  dependencies: readonly string[];
  nextDependency: number;
}

function findCycle(nodes: ReadonlyMap<string, ReadonlySet<string>>): string[] | undefined {
  const state = new Map<string, 'active' | 'complete'>();
  for (const rootId of nodes.keys()) {
    if (state.get(rootId) === 'complete') continue;
    const path: string[] = [rootId];
    const pathIndex = new Map<string, number>([[rootId, 0]]);
    const frames: VisitFrame[] = [
      {
        nodeId: rootId,
        dependencies: [...(nodes.get(rootId) ?? [])],
        nextDependency: 0,
      },
    ];
    state.set(rootId, 'active');

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      const dependencyId = frame.dependencies[frame.nextDependency];
      if (dependencyId === undefined) {
        frames.pop();
        path.pop();
        pathIndex.delete(frame.nodeId);
        state.set(frame.nodeId, 'complete');
        continue;
      }
      frame.nextDependency += 1;
      const dependencyState = state.get(dependencyId);
      if (dependencyState === 'complete') continue;
      if (dependencyState === 'active') {
        const start = pathIndex.get(dependencyId) ?? 0;
        return [...path.slice(start), dependencyId];
      }
      state.set(dependencyId, 'active');
      pathIndex.set(dependencyId, path.length);
      path.push(dependencyId);
      frames.push({
        nodeId: dependencyId,
        dependencies: [...(nodes.get(dependencyId) ?? [])],
        nextDependency: 0,
      });
    }
  }
  return undefined;
}

function readonlyGraph(
  nodes: ReadonlyMap<string, ReadonlySet<string>>,
  dependents: ReadonlyMap<string, ReadonlySet<string>>,
): DirectedGraph {
  return Object.freeze({
    nodes: new ReadonlyMapView(
      [...nodes].map(
        ([nodeId, dependencies]) => [nodeId, new ReadonlySetView(dependencies)] as const,
      ),
    ),
    dependents: new ReadonlyMapView(
      [...dependents].map(
        ([nodeId, nodeDependents]) => [nodeId, new ReadonlySetView(nodeDependents)] as const,
      ),
    ),
  });
}

export function createDirectedGraph(input: Iterable<DependencyNode>): Result<DirectedGraph> {
  const nodes = new Map<string, ReadonlySet<string>>();
  for (const node of input) {
    if (nodes.has(node.id)) return err(new DuplicateGraphNodeError(node.id));
    nodes.set(node.id, new Set(node.dependencies ?? []));
  }

  for (const [nodeId, dependencies] of nodes) {
    for (const dependencyId of dependencies) {
      if (!nodes.has(dependencyId)) {
        return err(new MissingGraphDependencyError(nodeId, dependencyId));
      }
    }
  }

  const cycle = findCycle(nodes);
  if (cycle) return err(new GraphCycleError(cycle));

  const dependents = new Map<string, Set<string>>();
  for (const nodeId of nodes.keys()) dependents.set(nodeId, new Set<string>());
  for (const [nodeId, dependencies] of nodes) {
    for (const dependencyId of dependencies) dependents.get(dependencyId)?.add(nodeId);
  }
  return ok(readonlyGraph(nodes, dependents));
}

export function topologicalLayers(graph: DirectedGraph): readonly (readonly string[])[] {
  const remaining = new Map<string, number>();
  for (const [nodeId, dependencies] of graph.nodes) remaining.set(nodeId, dependencies.size);

  let ready = [...remaining]
    .filter(([, dependencyCount]) => dependencyCount === 0)
    .map(([nodeId]) => nodeId);
  const layers: string[][] = [];
  while (ready.length > 0) {
    layers.push(ready);
    const next: string[] = [];
    for (const nodeId of ready) {
      for (const dependentId of graph.dependents.get(nodeId) ?? []) {
        const count = (remaining.get(dependentId) ?? 0) - 1;
        remaining.set(dependentId, count);
        if (count === 0) next.push(dependentId);
      }
    }
    ready = next;
  }
  return layers;
}

export function topologicalSort(input: Iterable<DependencyNode>): Result<readonly string[]> {
  const graph = createDirectedGraph(input);
  if (!graph.ok) return graph;
  return ok(topologicalLayers(graph.value).flat());
}

export function findGraphCycle(input: Iterable<DependencyNode>): readonly string[] | undefined {
  const nodes = new Map<string, ReadonlySet<string>>();
  for (const node of input) {
    if (!nodes.has(node.id)) nodes.set(node.id, new Set(node.dependencies ?? []));
  }
  return findCycle(nodes);
}
