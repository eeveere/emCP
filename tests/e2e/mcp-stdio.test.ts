import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';
import {
  startFakeEmbeddingServer,
  type FakeEmbeddingServer,
} from '../helpers/fake-embedding-server.js';

const servers: FakeEmbeddingServer[] = [];
const temporaryDirectories: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('MCP stdio server', () => {
  it('lists tools and calls health without corrupting protocol stdout', async () => {
    const embeddingServer = await startFakeEmbeddingServer({ dimensions: 5 });
    servers.push(embeddingServer);
    const indexDirectory = await mkdtemp(path.join(process.cwd(), '.mcp-index-test-'));
    temporaryDirectories.push(indexDirectory);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', path.resolve('src/index.ts'), 'serve'],
      cwd: process.cwd(),
      env: {
        ...getDefaultEnvironment(),
        SEMANTIC_MCP_ROOT: process.cwd(),
        SEMANTIC_MCP_DB: path.join(indexDirectory, 'index.db'),
        EMBEDDING_BASE_URL: embeddingServer.baseUrl,
        EMBEDDING_MODEL: 'fake-model',
      },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'semantic-code-mcp-test', version: '0.1.0' });

    try {
      await client.connect(transport);
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name)).toEqual([
        'semantic_health',
        'semantic_index_preview',
        'semantic_embedding_test',
        'semantic_chunk_preview',
        'semantic_index_status',
        'semantic_index',
        'semantic_search',
      ]);

      const preview = await client.callTool({
        name: 'semantic_index_preview',
        arguments: { paths: ['src'] },
      });
      expect(preview.isError).not.toBe(true);
      const previewContent = preview.structuredContent;
      if (
        typeof previewContent !== 'object' ||
        previewContent === null ||
        !('includedFileCount' in previewContent)
      ) {
        throw new Error('Preview response omitted includedFileCount');
      }
      expect(typeof previewContent.includedFileCount).toBe('number');
      expect(embeddingServer.requests).toHaveLength(0);

      const unavailableSearch = await client.callTool({
        name: 'semantic_search',
        arguments: { query: 'result error handling' },
      });
      expect(unavailableSearch.isError).toBe(true);
      expect(unavailableSearch.structuredContent).toMatchObject({
        error: { code: 'retrieval.index_not_ready' },
      });
      expect(embeddingServer.requests).toHaveLength(0);

      const chunks = await client.callTool({
        name: 'semantic_chunk_preview',
        arguments: { paths: ['src'] },
      });
      expect(chunks.isError).not.toBe(true);
      expect(chunks.structuredContent).toMatchObject({
        chunkerVersion: 'line-aware-v1',
      });
      expect(embeddingServer.requests).toHaveLength(0);

      const rejectedChunks = await client.callTool({
        name: 'semantic_chunk_preview',
        arguments: { paths: ['../outside'] },
      });
      expect(rejectedChunks.isError).toBe(true);
      expect(rejectedChunks.structuredContent).toMatchObject({
        ok: false,
        error: { name: 'UnsafeRepositoryPathError' },
      });
      expect(embeddingServer.requests).toHaveLength(0);

      const emptyStatus = await client.callTool({
        name: 'semantic_index_status',
        arguments: {},
      });
      expect(emptyStatus.isError).not.toBe(true);
      expect(emptyStatus.structuredContent).toMatchObject({ state: 'not-created' });
      expect(embeddingServer.requests).toHaveLength(0);

      const indexed = await client.callTool({
        name: 'semantic_index',
        arguments: { paths: ['src/core/result'] },
      });
      expect(indexed.isError).not.toBe(true);
      expect(indexed.structuredContent).toMatchObject({
        generation: {
          state: 'active',
          identity: { dimensions: 5, embeddingProfile: { id: 'generic', version: '1' } },
        },
        embedding: { profile: { id: 'generic', version: '1' } },
      });
      const requestsAfterIndex = embeddingServer.requests.length;
      expect(requestsAfterIndex).toBeGreaterThan(0);

      const unchangedIndex = await client.callTool({
        name: 'semantic_index',
        arguments: { paths: ['src/core/result'] },
      });
      expect(unchangedIndex.isError).not.toBe(true);
      expect(unchangedIndex.structuredContent).toMatchObject({
        mode: 'incremental',
        generationChanged: false,
        changes: { embeddedChunkCount: 0 },
      });
      expect(embeddingServer.requests).toHaveLength(requestsAfterIndex + 1);

      const searched = await client.callTool({
        name: 'semantic_search',
        arguments: { query: 'result error handling', limit: 2, paths: ['src/core/result'] },
      });
      expect(searched.isError).not.toBe(true);
      const searchContent = searched.structuredContent;
      if (
        typeof searchContent !== 'object' ||
        searchContent === null ||
        !('resultCount' in searchContent) ||
        !('results' in searchContent) ||
        !('strategy' in searchContent) ||
        !('semanticCandidateCount' in searchContent) ||
        !('lexicalCandidateCount' in searchContent) ||
        !('fusedCandidateCount' in searchContent) ||
        !Array.isArray(searchContent.results)
      ) {
        throw new Error('Search response omitted results');
      }
      expect(searchContent.resultCount).toBe(2);
      expect(searchContent.strategy).toBe('hybrid');
      expect(typeof searchContent.semanticCandidateCount).toBe('number');
      expect(typeof searchContent.lexicalCandidateCount).toBe('number');
      expect(typeof searchContent.fusedCandidateCount).toBe('number');
      expect(
        searchContent.results.every(
          (result: unknown) =>
            typeof result === 'object' &&
            result !== null &&
            'path' in result &&
            typeof result.path === 'string' &&
            result.path.startsWith('src/core/result/'),
        ),
      ).toBe(true);
      expect(JSON.stringify(searchContent)).not.toContain('embeddingText');
      expect(JSON.stringify(searchContent)).not.toContain('"vector"');
      expect(embeddingServer.requests.length).toBeGreaterThan(requestsAfterIndex);
      const requestsAfterSearch = embeddingServer.requests.length;

      const readyStatus = await client.callTool({
        name: 'semantic_index_status',
        arguments: {},
      });
      expect(readyStatus.structuredContent).toMatchObject({ state: 'ready' });
      expect(embeddingServer.requests).toHaveLength(requestsAfterSearch);

      const result = await client.callTool({ name: 'semantic_health', arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        embedding: {
          reachable: true,
          configuredModel: 'fake-model',
          profile: { id: 'generic', version: '1' },
        },
      });
    } finally {
      await client.close();
    }
  });
});
