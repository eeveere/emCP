import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { sanitizeError, SERVER_VERSION, summarizeExtractionReport } from '../core/index.js';
function toolError(error) {
    const payload = { ok: false, error: sanitizeError(error) };
    return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
    };
}
export function createMcpServer(config, service) {
    const server = new McpServer({ name: 'semantic-code-mcp', version: SERVER_VERSION }, {
        instructions: 'Use semantic tools for behavior, responsibility, concept, or architectural-purpose searches. Use exact-text tools for known identifiers.',
    });
    server.registerTool('semantic_health', {
        description: 'Check semantic-code service configuration, local embedding endpoint reachability, and index state.',
        inputSchema: z.object({}),
    }, async () => {
        const report = await service.health();
        return {
            content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
            structuredContent: report,
        };
    });
    server.registerTool('semantic_index_preview', {
        description: 'Safely preview repository files eligible for semantic indexing without sending content to the embedding endpoint.',
        inputSchema: z.object({
            paths: z
                .array(z.string().min(1).max(1_024))
                .max(50)
                .optional()
                .describe('Optional repository-relative files or directory prefixes to preview.'),
        }),
    }, async ({ paths }) => {
        const preview = await service.previewIndex(paths ? { paths } : undefined);
        const concisePreview = {
            repositoryRoot: preview.repositoryRoot,
            includedFileCount: preview.includedFileCount,
            excludedFileCount: preview.excludedFileCount,
            estimatedBytes: preview.estimatedBytes,
            languages: preview.languages,
            skippedFiles: preview.skippedFiles,
            warnings: preview.warnings,
        };
        return {
            content: [{ type: 'text', text: JSON.stringify(concisePreview, null, 2) }],
            structuredContent: concisePreview,
        };
    });
    server.registerTool('semantic_embedding_test', {
        description: 'Send a short diagnostic input to the configured embedding endpoint and validate its vector response.',
        inputSchema: z.object({ text: z.string().min(1).max(2_000).optional() }),
    }, async ({ text }, context) => {
        const result = await service.embeddingTest(text, context.mcpReq.signal);
        return {
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result,
        };
    });
    server.registerTool('semantic_chunk_preview', {
        description: 'Scan and deterministically extract line-aware chunks without embedding or persisting repository content.',
        inputSchema: z.object({
            paths: z
                .array(z.string().min(1).max(1_024))
                .max(50)
                .optional()
                .describe('Optional repository-relative files or directory prefixes to extract.'),
        }),
    }, async ({ paths }) => {
        const extraction = await service.extractIndex(paths ? { paths } : undefined);
        if (!extraction.ok)
            return toolError(extraction.error);
        const report = extraction.value;
        const summary = summarizeExtractionReport(report, 50);
        const conciseReport = { ...summary, skippedFiles: summary.skippedFiles.slice(0, 25) };
        return {
            content: [{ type: 'text', text: JSON.stringify(conciseReport, null, 2) }],
            structuredContent: conciseReport,
        };
    });
    server.registerTool('semantic_index_status', {
        description: 'Read the durable index state and active generation metadata without contacting the embedding endpoint.',
        inputSchema: z.object({}),
    }, async () => {
        const status = await service.indexStatus();
        if (!status.ok)
            return toolError(status.error);
        return {
            content: [{ type: 'text', text: JSON.stringify(status.value, null, 2) }],
            structuredContent: status.value,
        };
    });
    server.registerTool('semantic_index', {
        description: 'Incrementally synchronize and atomically activate the durable SQLite index. Exact unchanged chunks reuse local vectors; force performs a full re-embed and permits identity replacement.',
        inputSchema: z.object({
            paths: z
                .array(z.string().min(1).max(1_024))
                .max(50)
                .optional()
                .describe('Complete replacement-snapshot scope. Files outside these repository-relative paths are not retained.'),
            force: z
                .boolean()
                .optional()
                .describe('Perform a full re-embed and allow replacement when index identity changed.'),
        }),
    }, async ({ force, paths }, context) => {
        const indexed = await service.buildIndex({
            ...(paths ? { paths } : {}),
            ...(force === undefined ? {} : { force }),
            signal: context.mcpReq.signal,
        });
        if (!indexed.ok)
            return toolError(indexed.error);
        return {
            content: [{ type: 'text', text: JSON.stringify(indexed.value, null, 2) }],
            structuredContent: indexed.value,
        };
    });
    server.registerTool('semantic_search', {
        description: 'Search the active index with hybrid semantic and exact-term lexical ranking. Use it for behavior, responsibility, concepts, identifiers, and architectural purpose.',
        inputSchema: z.object({
            query: z.string().trim().min(1).max(8_192),
            limit: z
                .number()
                .int()
                .positive()
                .max(config.repository.search.maximumResults)
                .optional()
                .describe('Maximum matches to return.'),
            paths: z
                .array(z.string().min(1).max(1_024))
                .max(50)
                .optional()
                .describe('Optional repository-relative file or directory filters.'),
        }),
    }, async ({ limit, paths, query }, context) => {
        const searched = await service.search(query, {
            ...(limit === undefined ? {} : { limit }),
            ...(paths ? { paths } : {}),
            signal: context.mcpReq.signal,
        });
        if (!searched.ok)
            return toolError(searched.error);
        return {
            content: [{ type: 'text', text: JSON.stringify(searched.value, null, 2) }],
            structuredContent: searched.value,
        };
    });
    return server;
}
//# sourceMappingURL=server.js.map