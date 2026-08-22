import { describe, expect, it } from 'vitest';
import {
  createDirectedGraph,
  DuplicateGraphNodeError,
  GraphCycleError,
  MissingGraphDependencyError,
  topologicalSort,
} from '../../src/core/index.js';

describe('directed graph validation', () => {
  it('treats prototype property names as ordinary node IDs', () => {
    const sorted = topologicalSort([
      { id: '__proto__' },
      { id: 'constructor', dependencies: ['__proto__'] },
      { id: 'toString', dependencies: ['constructor'] },
    ]);
    expect(sorted).toEqual({ ok: true, value: ['__proto__', 'constructor', 'toString'] });

    const graph = createDirectedGraph([{ id: 'hasOwnProperty' }]);
    expect(graph.ok && graph.value.nodes.has('hasOwnProperty')).toBe(true);
    if (!graph.ok) return;
    expect((graph.value.nodes as unknown as { set?: unknown }).set).toBeUndefined();
    expect(
      (graph.value.nodes.get('hasOwnProperty') as unknown as { add?: unknown }).add,
    ).toBeUndefined();
    expect(Object.isFrozen(graph.value)).toBe(true);
    expect(Object.isFrozen(graph.value.nodes)).toBe(true);
    expect(Object.isFrozen(graph.value.nodes.get('hasOwnProperty'))).toBe(true);
    expect(Reflect.set(graph.value, 'nodes', new Map())).toBe(false);
    expect(graph.value.nodes.has('hasOwnProperty')).toBe(true);
  });

  it('returns typed duplicate, missing dependency, and cycle errors', () => {
    const duplicate = createDirectedGraph([{ id: 'a' }, { id: 'a' }]);
    expect(!duplicate.ok && duplicate.error).toBeInstanceOf(DuplicateGraphNodeError);

    const missing = createDirectedGraph([{ id: 'a', dependencies: ['missing'] }]);
    expect(!missing.ok && missing.error).toBeInstanceOf(MissingGraphDependencyError);

    const cycle = createDirectedGraph([
      { id: 'a', dependencies: ['b'] },
      { id: 'b', dependencies: ['a'] },
    ]);
    expect(!cycle.ok && cycle.error).toBeInstanceOf(GraphCycleError);
  });

  it('validates deep graphs without recursive stack growth', () => {
    const nodes = Array.from({ length: 20_000 }, (_, offset) => {
      const index = 19_999 - offset;
      return {
        id: `node-${index}`,
        ...(index > 0 ? { dependencies: [`node-${index - 1}`] } : {}),
      };
    });
    const graph = createDirectedGraph(nodes);
    expect(graph.ok && graph.value.nodes.size).toBe(20_000);
  });
});
