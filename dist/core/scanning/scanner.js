import path from 'node:path';
import ignore, {} from 'ignore';
import picomatch from 'picomatch';
import { DEFAULT_EXCLUDES } from '../../config/index.js';
import { isProbablyBinary } from './binary.js';
import { nodeRepositoryFileSystem } from './filesystem.js';
import { detectLanguage } from './language.js';
import { isPathInsideRoot, normalizeRepositoryPath } from './path-safety.js';
const decoder = new TextDecoder('utf-8', { fatal: false });
function physicalPathKey(value) {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
function compareCodeUnits(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
}
function createMatchers(patterns, matchBasenames = false) {
    return patterns.map((pattern) => picomatch(pattern, {
        dot: true,
        nocase: process.platform === 'win32',
        basename: matchBasenames && !pattern.includes('/'),
    }));
}
function portableDefaultExcludes() {
    return DEFAULT_EXCLUDES.flatMap((pattern) => pattern.includes('/') && !pattern.startsWith('**/') ? [pattern, `**/${pattern}`] : [pattern]);
}
function matches(matchers, candidate, directory) {
    return matchers.some((matcher) => matcher(candidate) ||
        (directory && (matcher(`${candidate}/`) || matcher(`${candidate}/__descendant__`))));
}
function gitignoreDecision(scopes, candidate, directory) {
    let ignored = false;
    for (const scope of scopes) {
        if (scope.basePath !== '' &&
            candidate !== scope.basePath &&
            !candidate.startsWith(`${scope.basePath}/`)) {
            continue;
        }
        const relative = scope.basePath === '' ? candidate : candidate.slice(scope.basePath.length + 1);
        if (relative === '')
            continue;
        const result = scope.matcher.test(directory ? `${relative}/` : relative);
        if (result.ignored)
            ignored = true;
        if (result.unignored)
            ignored = false;
    }
    return ignored;
}
function isRelevantToFilters(candidate, directory, filters) {
    if (filters.length === 0)
        return true;
    return filters.some((filter) => candidate === filter ||
        candidate.startsWith(`${filter}/`) ||
        (directory && filter.startsWith(`${candidate}/`)));
}
function recordSkip(context, pathValue, reason, detail) {
    context.skipped.push({ path: pathValue, reason, ...(detail ? { detail } : {}) });
}
async function loadIgnoreScope(context, logicalDirectory, physicalDirectory) {
    const ignorePath = path.join(physicalDirectory, '.gitignore');
    try {
        const content = decoder.decode(await context.fileSystem.readFile(ignorePath));
        return { basePath: logicalDirectory, matcher: ignore().add(content) };
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        context.warnings.push(`Could not read ${logicalDirectory ? `${logicalDirectory}/` : ''}.gitignore: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
    }
}
async function walkDirectory(context, logicalDirectory, physicalDirectory, inheritedScopes) {
    let canonicalDirectory;
    try {
        canonicalDirectory = await context.fileSystem.realpath(physicalDirectory);
    }
    catch (error) {
        recordSkip(context, logicalDirectory, 'unreadable', error instanceof Error ? error.message : String(error));
        return;
    }
    if (!isPathInsideRoot(context.root, canonicalDirectory)) {
        recordSkip(context, logicalDirectory, 'symlink-outside-root');
        return;
    }
    const canonicalKey = process.platform === 'win32' ? canonicalDirectory.toLowerCase() : canonicalDirectory;
    if (context.visitedDirectories.has(canonicalKey)) {
        recordSkip(context, logicalDirectory, 'symlink-cycle');
        return;
    }
    context.visitedDirectories.add(canonicalKey);
    const localScope = await loadIgnoreScope(context, logicalDirectory, physicalDirectory);
    const scopes = localScope ? [...inheritedScopes, localScope] : inheritedScopes;
    let names;
    try {
        names = (await context.fileSystem.readDirectory(physicalDirectory)).sort(compareCodeUnits);
    }
    catch (error) {
        recordSkip(context, logicalDirectory, 'unreadable', error instanceof Error ? error.message : String(error));
        return;
    }
    for (const name of names) {
        const logicalPath = normalizeRepositoryPath(logicalDirectory ? `${logicalDirectory}/${name}` : name);
        const physicalPath = path.join(physicalDirectory, name);
        if (context.indexDatabasePaths.has(physicalPathKey(physicalPath))) {
            recordSkip(context, logicalPath, 'excluded');
            continue;
        }
        let info;
        try {
            info = await context.fileSystem.lstat(physicalPath);
            if (info.isSymbolicLink()) {
                const target = await context.fileSystem.realpath(physicalPath);
                if (!isPathInsideRoot(context.root, target)) {
                    recordSkip(context, logicalPath, 'symlink-outside-root');
                    continue;
                }
                info = await context.fileSystem.stat(physicalPath);
            }
        }
        catch (error) {
            recordSkip(context, logicalPath, 'unreadable', error instanceof Error ? error.message : String(error));
            continue;
        }
        const directory = info.isDirectory();
        if (!isRelevantToFilters(logicalPath, directory, context.pathFilters))
            continue;
        if (matches(context.excludeMatchers, logicalPath, directory)) {
            recordSkip(context, logicalPath, 'excluded');
            continue;
        }
        if (gitignoreDecision(scopes, logicalPath, directory)) {
            recordSkip(context, logicalPath, 'gitignored');
            continue;
        }
        if (directory) {
            await walkDirectory(context, logicalPath, physicalPath, scopes);
            continue;
        }
        if (!info.isFile())
            continue;
        if (!matches(context.includeMatchers, logicalPath, false)) {
            recordSkip(context, logicalPath, 'not-included');
            continue;
        }
        if (info.size > context.config.maximumFileBytes) {
            recordSkip(context, logicalPath, 'too-large', `${info.size} bytes`);
            continue;
        }
        try {
            const canonicalFile = await context.fileSystem.realpath(physicalPath);
            if (!isPathInsideRoot(context.root, canonicalFile)) {
                recordSkip(context, logicalPath, 'path-escape');
                continue;
            }
            if (context.indexDatabasePaths.has(physicalPathKey(canonicalFile))) {
                recordSkip(context, logicalPath, 'excluded');
                continue;
            }
            const bytes = await context.fileSystem.readFile(physicalPath);
            if (isProbablyBinary(bytes)) {
                recordSkip(context, logicalPath, 'binary');
                continue;
            }
            context.files.push({
                path: logicalPath,
                absolutePath: canonicalFile,
                language: detectLanguage(logicalPath),
                size: info.size,
                content: decoder.decode(bytes),
            });
        }
        catch (error) {
            recordSkip(context, logicalPath, 'unreadable', error instanceof Error ? error.message : String(error));
        }
    }
}
export async function scanRepository(config, options = {}, fileSystem = nodeRepositoryFileSystem) {
    const root = await fileSystem.realpath(config.root);
    const pathFilters = (options.paths ?? [])
        .map(normalizeRepositoryPath)
        .filter((value) => value !== '');
    const context = {
        root,
        config,
        fileSystem,
        includeMatchers: createMatchers(config.repository.include),
        excludeMatchers: [
            ...createMatchers(portableDefaultExcludes(), true),
            ...createMatchers(config.repository.exclude),
        ],
        pathFilters,
        indexDatabasePaths: new Set([config.databasePath, `${config.databasePath}-wal`, `${config.databasePath}-shm`].map(physicalPathKey)),
        visitedDirectories: new Set(),
        files: [],
        skipped: [],
        warnings: [],
    };
    await walkDirectory(context, '', root, []);
    context.files.sort((a, b) => compareCodeUnits(a.path, b.path));
    context.skipped.sort((a, b) => compareCodeUnits(a.path, b.path) || compareCodeUnits(a.reason, b.reason));
    return {
        root,
        files: context.files,
        skipped: context.skipped,
        warnings: context.warnings.sort(compareCodeUnits),
    };
}
export async function previewRepository(config, options = {}, fileSystem = nodeRepositoryFileSystem) {
    const scan = await scanRepository(config, options, fileSystem);
    const languageCounts = new Map();
    for (const file of scan.files) {
        languageCounts.set(file.language, (languageCounts.get(file.language) ?? 0) + 1);
    }
    const languages = Object.fromEntries(languageCounts);
    return {
        repositoryRoot: scan.root,
        includedFileCount: scan.files.length,
        excludedFileCount: scan.skipped.length,
        estimatedBytes: scan.files.reduce((total, file) => total + file.size, 0),
        languages,
        files: scan.files.map(({ path: filePath, language, size }) => ({
            path: filePath,
            language,
            size,
        })),
        skippedFiles: scan.skipped.slice(0, 25),
        warnings: scan.warnings,
    };
}
//# sourceMappingURL=scanner.js.map