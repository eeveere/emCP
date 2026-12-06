import { err, ok } from '../result/index.js';
import { DuplicateGraphNodeError, GraphCycleError, MissingGraphDependencyError } from './errors.js';
class ReadonlySetView {
    #values;
    constructor(values) {
        this.#values = new Set(values);
        Object.freeze(this);
    }
    get size() {
        return this.#values.size;
    }
    [Symbol.toStringTag] = 'ReadonlySet';
    has(value) {
        return this.#values.has(value);
    }
    entries() {
        return this.#values.entries();
    }
    keys() {
        return this.#values.keys();
    }
    values() {
        return this.#values.values();
    }
    [Symbol.iterator]() {
        return this.#values[Symbol.iterator]();
    }
    forEach(callback, thisArgument) {
        for (const value of this.#values)
            callback.call(thisArgument, value, value, this);
    }
}
class ReadonlyMapView {
    #values;
    constructor(values) {
        this.#values = new Map(values);
        Object.freeze(this);
    }
    get size() {
        return this.#values.size;
    }
    [Symbol.toStringTag] = 'ReadonlyMap';
    get(key) {
        return this.#values.get(key);
    }
    has(key) {
        return this.#values.has(key);
    }
    entries() {
        return this.#values.entries();
    }
    keys() {
        return this.#values.keys();
    }
    values() {
        return this.#values.values();
    }
    [Symbol.iterator]() {
        return this.#values[Symbol.iterator]();
    }
    forEach(callback, thisArgument) {
        for (const [key, value] of this.#values)
            callback.call(thisArgument, value, key, this);
    }
}
function findCycle(nodes) {
    const state = new Map();
    for (const rootId of nodes.keys()) {
        if (state.get(rootId) === 'complete')
            continue;
        const path = [rootId];
        const pathIndex = new Map([[rootId, 0]]);
        const frames = [
            {
                nodeId: rootId,
                dependencies: [...(nodes.get(rootId) ?? [])],
                nextDependency: 0,
            },
        ];
        state.set(rootId, 'active');
        while (frames.length > 0) {
            const frame = frames[frames.length - 1];
            if (!frame)
                break;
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
            if (dependencyState === 'complete')
                continue;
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
function readonlyGraph(nodes, dependents) {
    return Object.freeze({
        nodes: new ReadonlyMapView([...nodes].map(([nodeId, dependencies]) => [nodeId, new ReadonlySetView(dependencies)])),
        dependents: new ReadonlyMapView([...dependents].map(([nodeId, nodeDependents]) => [nodeId, new ReadonlySetView(nodeDependents)])),
    });
}
export function createDirectedGraph(input) {
    const nodes = new Map();
    for (const node of input) {
        if (nodes.has(node.id))
            return err(new DuplicateGraphNodeError(node.id));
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
    if (cycle)
        return err(new GraphCycleError(cycle));
    const dependents = new Map();
    for (const nodeId of nodes.keys())
        dependents.set(nodeId, new Set());
    for (const [nodeId, dependencies] of nodes) {
        for (const dependencyId of dependencies)
            dependents.get(dependencyId)?.add(nodeId);
    }
    return ok(readonlyGraph(nodes, dependents));
}
export function topologicalLayers(graph) {
    const remaining = new Map();
    for (const [nodeId, dependencies] of graph.nodes)
        remaining.set(nodeId, dependencies.size);
    let ready = [...remaining]
        .filter(([, dependencyCount]) => dependencyCount === 0)
        .map(([nodeId]) => nodeId);
    const layers = [];
    while (ready.length > 0) {
        layers.push(ready);
        const next = [];
        for (const nodeId of ready) {
            for (const dependentId of graph.dependents.get(nodeId) ?? []) {
                const count = (remaining.get(dependentId) ?? 0) - 1;
                remaining.set(dependentId, count);
                if (count === 0)
                    next.push(dependentId);
            }
        }
        ready = next;
    }
    return layers;
}
export function topologicalSort(input) {
    const graph = createDirectedGraph(input);
    if (!graph.ok)
        return graph;
    return ok(topologicalLayers(graph.value).flat());
}
export function findGraphCycle(input) {
    const nodes = new Map();
    for (const node of input) {
        if (!nodes.has(node.id))
            nodes.set(node.id, new Set(node.dependencies ?? []));
    }
    return findCycle(nodes);
}
//# sourceMappingURL=graph.js.map