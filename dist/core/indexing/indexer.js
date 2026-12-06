import path from 'node:path';
import { createEmbeddingInputProfile, embeddingProfilesEqual, prepareEmbeddingInputs, validateEmbeddingProfileIdentity, } from '../embedding/index.js';
import { EmbeddingOperationDiagnosticsCollector } from '../embedding/diagnostics.js';
import { CHUNKER_VERSION, EMBEDDING_TEXT_VERSION, scanAndExtractRepository, } from '../extraction/index.js';
import { KeyedLock } from '../workflow/index.js';
import { asError, err, ok } from '../result/index.js';
import { IndexIdentityMismatchError, InvalidIndexIdentityError, InvalidVectorError, } from './errors.js';
import { readIndexStatus, SQLiteIndexStore } from './sqlite-store.js';
import { VECTOR_FORMAT_VERSION, } from './types.js';
const repositoryIndexLocks = new KeyedLock();
function lockKey(databasePath) {
    const resolved = path.resolve(databasePath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
function notifyProgress(options, progress) {
    if (!options.onProgress)
        return;
    try {
        void Promise.resolve(options.onProgress(Object.freeze(progress))).catch(() => undefined);
    }
    catch {
        // Progress observers cannot affect index correctness.
    }
}
function createIndexIdentity(identified, repositoryRoot, embeddingProfile) {
    if (identified.provider.trim() === '') {
        throw new InvalidIndexIdentityError('Embedding provider identity must not be empty');
    }
    if (identified.model.trim() === '') {
        throw new InvalidIndexIdentityError('Embedding model identity must not be empty');
    }
    if (!Number.isSafeInteger(identified.dimensions) || identified.dimensions <= 0) {
        throw new InvalidIndexIdentityError('Embedding dimensions must be a positive integer');
    }
    let endpoint;
    try {
        endpoint = new URL(identified.baseUrl);
    }
    catch {
        throw new InvalidIndexIdentityError('Embedding identity has an invalid endpoint');
    }
    if (!['http:', 'https:'].includes(endpoint.protocol)) {
        throw new InvalidIndexIdentityError('Embedding identity endpoint must use http or https');
    }
    if (endpoint.username || endpoint.password) {
        throw new InvalidIndexIdentityError('Embedding identity endpoint must not contain credentials');
    }
    return {
        ...identified,
        provider: identified.provider.trim(),
        model: identified.model.trim(),
        baseUrl: endpoint.toString().replace(/\/$/, ''),
        embeddingProfile,
        repositoryRoot,
        chunkerVersion: CHUNKER_VERSION,
        embeddingTextVersion: EMBEDDING_TEXT_VERSION,
        vectorFormat: VECTOR_FORMAT_VERSION,
    };
}
function chunksEqual(left, right) {
    return (left.id === right.id &&
        left.ordinal === right.ordinal &&
        left.path === right.path &&
        left.language === right.language &&
        left.startLine === right.startLine &&
        left.endLine === right.endLine &&
        left.tokenCount === right.tokenCount &&
        left.content === right.content &&
        left.embeddingText === right.embeddingText);
}
function createBuildPlan(report, snapshot, reuseCompatible) {
    const previousFiles = new Map(snapshot?.files.map((file) => [file.path, file]) ?? []);
    const previousChunks = new Map(snapshot?.chunks.map((stored) => [stored.chunk.id, stored]) ?? []);
    const previousChunksByPath = new Map();
    for (const stored of snapshot?.chunks ?? []) {
        const chunks = previousChunksByPath.get(stored.chunk.path) ?? [];
        chunks.push(stored.chunk);
        previousChunksByPath.set(stored.chunk.path, chunks);
    }
    let addedFileCount = 0;
    let modifiedFileCount = 0;
    let unchangedFileCount = 0;
    const currentPaths = new Set();
    for (const file of report.files) {
        currentPaths.add(file.path);
        const previous = previousFiles.get(file.path);
        if (!previous) {
            addedFileCount += 1;
            continue;
        }
        const oldChunks = previousChunksByPath.get(file.path) ?? [];
        const exactFile = file.language === previous.language &&
            file.size === previous.size &&
            file.contentHash === previous.contentHash &&
            file.chunks.length === oldChunks.length &&
            file.chunks.every((chunk, index) => {
                const oldChunk = oldChunks[index];
                return oldChunk !== undefined && chunksEqual(chunk, oldChunk);
            });
        if (exactFile)
            unchangedFileCount += 1;
        else
            modifiedFileCount += 1;
    }
    let deletedFileCount = 0;
    for (const previousPath of previousFiles.keys()) {
        if (!currentPaths.has(previousPath))
            deletedFileCount += 1;
    }
    const reusedChunks = [];
    const chunksToEmbed = [];
    for (let sequence = 0; sequence < report.chunks.length; sequence += 1) {
        const chunk = report.chunks[sequence];
        if (!chunk)
            continue;
        const previous = previousChunks.get(chunk.id);
        if (reuseCompatible && previous && chunksEqual(chunk, previous.chunk)) {
            reusedChunks.push({ sourceChunkId: previous.chunk.id, sequence, chunk });
        }
        else {
            chunksToEmbed.push({ sequence, chunk });
        }
    }
    const changes = {
        addedFileCount,
        modifiedFileCount,
        deletedFileCount,
        unchangedFileCount,
        embeddedChunkCount: chunksToEmbed.length,
        reusedChunkCount: reusedChunks.length,
    };
    return {
        mode: reuseCompatible ? 'incremental' : 'full',
        changes,
        reusedChunks,
        chunksToEmbed,
        isNoop: reuseCompatible &&
            addedFileCount === 0 &&
            modifiedFileCount === 0 &&
            deletedFileCount === 0 &&
            reusedChunks.length === report.chunks.length &&
            snapshot?.chunks.length === report.chunks.length,
    };
}
function createBuildReport(databasePath, extraction, generation, plan, generationChanged, embedding) {
    return {
        databasePath,
        generation,
        mode: plan.mode,
        generationChanged,
        changes: plan.changes,
        embedding,
        scannedFileCount: extraction.scannedFileCount,
        skippedFiles: extraction.skippedFiles,
        warnings: extraction.warnings,
    };
}
export function indexIdentitiesEqual(left, right) {
    return (left.repositoryRoot === right.repositoryRoot &&
        left.provider === right.provider &&
        left.baseUrl === right.baseUrl &&
        left.model === right.model &&
        left.dimensions === right.dimensions &&
        embeddingProfilesEqual(left.embeddingProfile, right.embeddingProfile) &&
        left.chunkerVersion === right.chunkerVersion &&
        left.embeddingTextVersion === right.embeddingTextVersion &&
        Object.is(left.vectorFormat, right.vectorFormat));
}
export function getRepositoryIndexStatus(databasePath) {
    return Promise.resolve(readIndexStatus(databasePath));
}
export function buildRepositoryIndex(config, provider, options = {}, dependencies = {}) {
    return repositoryIndexLocks.runExclusiveResult(lockKey(config.databasePath), async () => {
        const timestamp = () => (dependencies.now ?? (() => new Date()))().toISOString();
        const configuredProfile = dependencies.embeddingProfile
            ? ok(dependencies.embeddingProfile)
            : createEmbeddingInputProfile(config.embedding.profile);
        if (!configuredProfile.ok)
            return configuredProfile;
        const embeddingProfile = configuredProfile.value;
        const profileIdentity = validateEmbeddingProfileIdentity(embeddingProfile.identity);
        if (!profileIdentity.ok)
            return profileIdentity;
        const embeddingDiagnostics = new EmbeddingOperationDiagnosticsCollector(profileIdentity.value, config.embedding);
        try {
            options.signal?.throwIfAborted();
        }
        catch (error) {
            return err(asError(error));
        }
        notifyProgress(options, { phase: 'extracting', completedChunks: 0, totalChunks: 0 });
        const extraction = await scanAndExtractRepository(config, options.paths ? { paths: options.paths } : {}, dependencies);
        if (!extraction.ok)
            return extraction;
        const report = extraction.value;
        try {
            options.signal?.throwIfAborted();
        }
        catch (error) {
            return err(asError(error));
        }
        notifyProgress(options, {
            phase: 'identifying',
            completedChunks: 0,
            totalChunks: report.chunkCount,
        });
        let identified;
        try {
            const diagnostic = await prepareEmbeddingInputs(embeddingProfile, ['semantic-code-mcp dimension probe'], 'diagnostic');
            if (!diagnostic.ok)
                return diagnostic;
            identified = await provider.identify(options.signal, diagnostic.value[0]);
            embeddingDiagnostics.capture(provider);
            options.signal?.throwIfAborted();
        }
        catch (error) {
            return err(asError(error));
        }
        let identity;
        try {
            identity = createIndexIdentity(identified, report.repositoryRoot, profileIdentity.value);
        }
        catch (error) {
            return err(asError(error));
        }
        const opened = SQLiteIndexStore.open(config.databasePath, dependencies.ownerPid);
        if (!opened.ok)
            return opened;
        const store = opened.value;
        let generationId;
        try {
            const status = store.status();
            if (!status.ok)
                return status;
            const activeGeneration = status.value.activeGeneration;
            const activeIdentity = activeGeneration?.identity;
            if (activeIdentity && !options.force && !indexIdentitiesEqual(activeIdentity, identity)) {
                return err(new IndexIdentityMismatchError());
            }
            let snapshot;
            if (activeGeneration) {
                const captured = store.readGenerationSnapshot(activeGeneration.id);
                if (!captured.ok)
                    return captured;
                snapshot = captured.value;
            }
            const reuseCompatible = activeIdentity !== undefined &&
                !options.force &&
                indexIdentitiesEqual(activeIdentity, identity);
            const plan = createBuildPlan(report, snapshot, reuseCompatible);
            if (plan.isNoop && status.value.state !== 'building' && activeGeneration) {
                options.signal?.throwIfAborted();
                const confirmed = store.confirmActiveGeneration(activeGeneration.id);
                if (!confirmed.ok)
                    return confirmed;
                notifyProgress(options, {
                    phase: 'embedding',
                    completedChunks: report.chunkCount,
                    totalChunks: report.chunkCount,
                });
                options.signal?.throwIfAborted();
                notifyProgress(options, {
                    phase: 'committing',
                    completedChunks: report.chunkCount,
                    totalChunks: report.chunkCount,
                });
                options.signal?.throwIfAborted();
                return ok(createBuildReport(config.databasePath, report, confirmed.value, plan, false, embeddingDiagnostics.summary()));
            }
            const begun = store.beginGeneration(identity, report, timestamp(), activeGeneration?.id ?? null);
            if (!begun.ok)
                return begun;
            generationId = begun.value;
            if (plan.reusedChunks.length > 0) {
                if (!activeGeneration)
                    throw new Error('Reusable chunks require an active generation');
                const copied = store.copyChunks(activeGeneration.id, generationId, plan.reusedChunks);
                if (!copied.ok)
                    throw copied.error;
            }
            if (plan.reusedChunks.length > 0 && plan.chunksToEmbed.length === 0) {
                notifyProgress(options, {
                    phase: 'embedding',
                    completedChunks: report.chunkCount,
                    totalChunks: report.chunkCount,
                });
            }
            for (let offset = 0; offset < plan.chunksToEmbed.length; offset += config.embedding.batchSize) {
                options.signal?.throwIfAborted();
                const plannedChunks = plan.chunksToEmbed.slice(offset, offset + config.embedding.batchSize);
                notifyProgress(options, {
                    phase: 'embedding',
                    completedChunks: plan.reusedChunks.length + offset,
                    totalChunks: report.chunkCount,
                });
                options.signal?.throwIfAborted();
                const prepared = await prepareEmbeddingInputs(embeddingProfile, plannedChunks.map(({ chunk }) => chunk.embeddingText), 'document');
                if (!prepared.ok)
                    throw prepared.error;
                const vectors = await provider.embed([...prepared.value], options.signal);
                embeddingDiagnostics.capture(provider);
                if (vectors.length !== plannedChunks.length) {
                    throw new InvalidVectorError('Embedding provider returned an unexpected vector count', {
                        actualCount: vectors.length,
                        expectedCount: plannedChunks.length,
                    });
                }
                const storedChunks = [];
                for (let index = 0; index < plannedChunks.length; index += 1) {
                    const planned = plannedChunks[index];
                    const vector = vectors[index];
                    if (!planned || !vector) {
                        throw new InvalidVectorError('Embedding provider omitted a vector');
                    }
                    storedChunks.push({ sequence: planned.sequence, chunk: planned.chunk, vector });
                }
                const written = store.writeChunks(generationId, storedChunks);
                if (!written.ok)
                    throw written.error;
            }
            options.signal?.throwIfAborted();
            notifyProgress(options, {
                phase: 'committing',
                completedChunks: report.chunkCount,
                totalChunks: report.chunkCount,
            });
            options.signal?.throwIfAborted();
            const activated = store.activateGeneration(generationId, timestamp());
            if (!activated.ok)
                throw activated.error;
            generationId = undefined;
            return ok(createBuildReport(config.databasePath, report, activated.value, plan, true, embeddingDiagnostics.summary()));
        }
        catch (error) {
            if (generationId !== undefined) {
                const failed = store.failGeneration(generationId, error, timestamp());
                if (!failed.ok)
                    return failed;
            }
            return err(asError(error));
        }
        finally {
            store.close();
        }
    });
}
//# sourceMappingURL=indexer.js.map