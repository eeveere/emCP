export interface DependencyNode {
    id: string;
    dependencies?: readonly string[];
}
export interface DirectedGraph {
    readonly nodes: ReadonlyMap<string, ReadonlySet<string>>;
    readonly dependents: ReadonlyMap<string, ReadonlySet<string>>;
}
//# sourceMappingURL=types.d.ts.map