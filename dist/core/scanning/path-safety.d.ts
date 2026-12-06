export declare class UnsafeRepositoryPathError extends Error {
    constructor(input: string, reason: string);
}
export declare function normalizeRepositoryPath(input: string): string;
export declare function isPathInsideRoot(root: string, candidate: string): boolean;
//# sourceMappingURL=path-safety.d.ts.map