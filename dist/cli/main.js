import { sanitizeError, summarizeExtractionReport, } from '../core/index.js';
import { serveMcpStdio } from '../mcp/index.js';
const HELP = `semantic-code-mcp — local semantic code search

Usage:
  semantic-code-mcp health [--json]
  semantic-code-mcp preview [--path <repository-path>] [--json]
  semantic-code-mcp extract [--path <repository-path>] [--json]
  semantic-code-mcp index [--path <repository-path>] [--json]
  semantic-code-mcp status [--json]
  semantic-code-mcp search <query> [--limit <count>] [--path <repository-path>] [--json]
  semantic-code-mcp rebuild --force [--path <repository-path>] [--json]
  semantic-code-mcp embedding-test [text] [--json]
  semantic-code-mcp serve
  semantic-code-mcp --help

Index path filters define the complete replacement snapshot; files outside that scope are not retained.

`;
function valuesAfter(args, flag) {
    const values = [];
    for (let index = 0; index < args.length; index += 1) {
        const value = args[index + 1];
        if (args[index] !== flag)
            continue;
        if (value === undefined || value.startsWith('-'))
            return undefined;
        values.push(value);
    }
    return values;
}
function valueAfter(args, flag) {
    const index = args.indexOf(flag);
    return index < 0 ? undefined : args[index + 1];
}
function terminalSafe(value) {
    let output = '';
    for (const character of value) {
        const codePoint = character.codePointAt(0) ?? 0xfffd;
        const isUnsafeControl = (codePoint >= 0 && codePoint <= 8) ||
            codePoint === 11 ||
            codePoint === 12 ||
            (codePoint >= 14 && codePoint <= 31) ||
            (codePoint >= 127 && codePoint <= 159);
        output += isUnsafeControl ? `\\u${codePoint.toString(16).padStart(4, '0')}` : character;
    }
    return output;
}
export async function runCli(args, config, service) {
    const command = args.find((argument) => !argument.startsWith('-'));
    const json = args.includes('--json');
    if (!command || command === 'help' || args.includes('--help') || args.includes('-h')) {
        process.stdout.write(HELP);
        return 0;
    }
    if (command === 'serve') {
        serveMcpStdio(config, service);
        return 0;
    }
    if (command === 'health') {
        const report = await service.health();
        process.stdout.write(json
            ? `${JSON.stringify(report)}\n`
            : [
                `Embedding endpoint: ${report.embedding.reachable ? 'reachable' : 'unreachable'}`,
                `Model: ${report.embedding.configuredModel}`,
                `Embedding profile: ${report.embedding.profile?.id ?? 'generic'}@${report.embedding.profile?.version ?? '1'}`,
                `Dimensions: ${report.embedding.identity?.dimensions ?? 'unknown'}`,
                `Index: ${report.index.state}`,
                ...(report.index.error ? [`Index error: ${report.index.error}`] : []),
                ...(report.embedding.error ? [`Error: ${report.embedding.error}`] : []),
            ].join('\n') + '\n');
        return report.embedding.reachable ? 0 : 2;
    }
    if (command === 'preview') {
        const paths = valuesAfter(args, '--path');
        if (!paths) {
            process.stderr.write('--path requires a repository-relative path\n');
            return 64;
        }
        const preview = await service.previewIndex(paths.length > 0 ? { paths } : undefined);
        process.stdout.write(json
            ? `${JSON.stringify(preview)}\n`
            : [
                `Included files: ${preview.includedFileCount}`,
                `Skipped entries: ${preview.excludedFileCount}`,
                `Estimated bytes: ${preview.estimatedBytes}`,
                `Languages: ${Object.entries(preview.languages)
                    .map(([language, count]) => `${language}=${count}`)
                    .join(', ') || 'none'}`,
                ...(preview.warnings.length > 0 ? [`Warnings: ${preview.warnings.join('; ')}`] : []),
            ].join('\n') + '\n');
        return 0;
    }
    if (command === 'extract') {
        const paths = valuesAfter(args, '--path');
        if (!paths) {
            process.stderr.write('--path requires a repository-relative path\n');
            return 64;
        }
        const extraction = await service.extractIndex(paths.length > 0 ? { paths } : undefined);
        if (!extraction.ok) {
            const error = sanitizeError(extraction.error);
            if (json)
                process.stdout.write(`${JSON.stringify({ ok: false, error })}\n`);
            else
                process.stderr.write(`Extraction failed: ${error.message}\n`);
            return 1;
        }
        const report = extraction.value;
        process.stdout.write(json
            ? `${JSON.stringify(summarizeExtractionReport(report))}\n`
            : [
                `Scanned files: ${report.scannedFileCount}`,
                `Extracted files: ${report.extractedFileCount}`,
                `Chunks: ${report.chunkCount}`,
                `Chunker: ${report.chunkerVersion}`,
                ...(report.warnings.length > 0 ? [`Warnings: ${report.warnings.join('; ')}`] : []),
            ].join('\n') + '\n');
        return 0;
    }
    if (command === 'status') {
        const status = await service.indexStatus();
        if (!status.ok) {
            const error = sanitizeError(status.error);
            if (json)
                process.stdout.write(`${JSON.stringify({ ok: false, error })}\n`);
            else
                process.stderr.write(`Unable to read index status: ${error.message}\n`);
            return 1;
        }
        const report = status.value;
        process.stdout.write(json
            ? `${JSON.stringify(report)}\n`
            : [
                `Index: ${report.state}`,
                `Database: ${report.databasePath}`,
                ...(report.activeGeneration
                    ? [
                        `Generation: ${report.activeGeneration.id}`,
                        `Files: ${report.activeGeneration.fileCount}`,
                        `Chunks: ${report.activeGeneration.chunkCount}`,
                        `Model: ${report.activeGeneration.identity.model}`,
                        `Embedding profile: ${report.activeGeneration.identity.embeddingProfile?.id ?? 'generic'}@${report.activeGeneration.identity.embeddingProfile?.version ?? '1'}`,
                        `Dimensions: ${report.activeGeneration.identity.dimensions}`,
                        `Completed: ${report.activeGeneration.completedAt ?? 'unknown'}`,
                    ]
                    : []),
            ].join('\n') + '\n');
        return 0;
    }
    if (command === 'search') {
        const commandIndex = args.indexOf(command);
        const query = args[commandIndex + 1];
        if (!query || query.startsWith('-')) {
            process.stderr.write('search requires a query\n');
            return 64;
        }
        const limitInput = valueAfter(args, '--limit');
        if (args.includes('--limit') && (!limitInput || !/^\d+$/.test(limitInput))) {
            process.stderr.write('--limit requires a positive integer\n');
            return 64;
        }
        const limit = limitInput === undefined ? undefined : Number(limitInput);
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) {
            process.stderr.write('--limit requires a positive integer\n');
            return 64;
        }
        const paths = valuesAfter(args, '--path');
        if (!paths) {
            process.stderr.write('--path requires a repository-relative path\n');
            return 64;
        }
        const searched = await service.search(query, {
            ...(limit === undefined ? {} : { limit }),
            ...(paths.length === 0 ? {} : { paths }),
        });
        if (!searched.ok) {
            const error = sanitizeError(searched.error);
            if (json)
                process.stdout.write(`${JSON.stringify({ ok: false, error })}\n`);
            else
                process.stderr.write(`Search failed: ${error.message}\n`);
            return 1;
        }
        const report = searched.value;
        process.stdout.write(json
            ? `${JSON.stringify(report)}\n`
            : report.results.length === 0
                ? 'No matches.\n'
                : `${report.results
                    .map((result, index) => `${index + 1}. ${terminalSafe(result.path)}:${result.startLine}-${result.endLine} (hybrid score ${result.score.toFixed(4)})\n${terminalSafe(result.content)}`)
                    .join('\n\n')}\n`);
        return 0;
    }
    if (command === 'index' || command === 'rebuild') {
        if (command === 'rebuild' && !args.includes('--force')) {
            process.stderr.write('rebuild requires --force to perform a full re-embed\n');
            return 64;
        }
        const paths = valuesAfter(args, '--path');
        if (!paths) {
            process.stderr.write('--path requires a repository-relative path\n');
            return 64;
        }
        const indexed = await service.buildIndex({
            ...(paths.length > 0 ? { paths } : {}),
            ...(command === 'rebuild' ? { force: true } : {}),
            ...(!json
                ? {
                    onProgress: (progress) => {
                        const count = progress.totalChunks > 0
                            ? ` (${progress.completedChunks}/${progress.totalChunks} chunks)`
                            : '';
                        process.stderr.write(`Indexing: ${progress.phase}${count}\n`);
                    },
                }
                : {}),
        });
        if (!indexed.ok) {
            const error = sanitizeError(indexed.error);
            if (json)
                process.stdout.write(`${JSON.stringify({ ok: false, error })}\n`);
            else
                process.stderr.write(`Indexing failed: ${error.message}\n`);
            return 1;
        }
        const report = indexed.value;
        process.stdout.write(json
            ? `${JSON.stringify(report)}\n`
            : [
                report.generationChanged === false
                    ? `Index unchanged; active generation: ${report.generation.id}`
                    : `Activated generation: ${report.generation.id}`,
                ...(report.mode ? [`Mode: ${report.mode}`] : []),
                ...(report.changes
                    ? [
                        `File changes: added=${report.changes.addedFileCount}, modified=${report.changes.modifiedFileCount}, deleted=${report.changes.deletedFileCount}, unchanged=${report.changes.unchangedFileCount}`,
                        `Chunk work: embedded=${report.changes.embeddedChunkCount}, reused=${report.changes.reusedChunkCount}`,
                    ]
                    : []),
                `Files: ${report.generation.fileCount}`,
                `Chunks: ${report.generation.chunkCount}`,
                `Model: ${report.generation.identity.model}`,
                `Embedding profile: ${report.generation.identity.embeddingProfile?.id ?? 'generic'}@${report.generation.identity.embeddingProfile?.version ?? '1'}`,
                `Dimensions: ${report.generation.identity.dimensions}`,
                ...(report.embedding && report.embedding.adaptiveSplitCount > 0
                    ? [
                        `Adaptive batches: splits=${report.embedding.adaptiveSplitCount}, successful=${report.embedding.successfulBatchSizes.join(',')}`,
                    ]
                    : []),
                ...(report.warnings.length > 0 ? [`Warnings: ${report.warnings.join('; ')}`] : []),
            ].join('\n') + '\n');
        return 0;
    }
    if (command === 'embedding-test') {
        const commandIndex = args.indexOf(command);
        const text = args.slice(commandIndex + 1).find((argument) => !argument.startsWith('-'));
        const result = await service.embeddingTest(text);
        process.stdout.write(json ? `${JSON.stringify(result)}\n` : `Vector dimensions: ${result.dimensions}\n`);
        return 0;
    }
    process.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
    return 64;
}
//# sourceMappingURL=main.js.map