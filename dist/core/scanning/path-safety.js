import path from 'node:path';
export class UnsafeRepositoryPathError extends Error {
    constructor(input, reason) {
        super(`Unsafe repository path ${JSON.stringify(input)}: ${reason}`);
        this.name = 'UnsafeRepositoryPathError';
    }
}
export function normalizeRepositoryPath(input) {
    if (input.includes('\0'))
        throw new UnsafeRepositoryPathError(input, 'contains a null byte');
    const portable = input.replaceAll('\\', '/');
    if (portable.startsWith('/') || /^[A-Za-z]:\//.test(portable)) {
        throw new UnsafeRepositoryPathError(input, 'absolute paths are not allowed');
    }
    const normalized = path.posix.normalize(portable).replace(/^\.\//, '').replace(/\/$/, '');
    if (normalized === '' || normalized === '.')
        return '';
    if (normalized === '..' || normalized.startsWith('../')) {
        throw new UnsafeRepositoryPathError(input, 'path traversal is not allowed');
    }
    return normalized;
}
export function isPathInsideRoot(root, candidate) {
    const relative = path.relative(root, candidate);
    return (relative === '' ||
        (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)));
}
//# sourceMappingURL=path-safety.js.map