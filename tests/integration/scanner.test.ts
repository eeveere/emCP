import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig, type RuntimeConfig } from '../../src/config/index.js';
import {
  nodeRepositoryFileSystem,
  previewRepository,
  type EmbeddingProvider,
  type RepositoryFileSystem,
} from '../../src/core/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () =>
  Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  ),
);

async function createFixture(): Promise<{ root: string; config: RuntimeConfig }> {
  const temporaryDirectory = await mkdtemp(path.join(process.cwd(), '.scanner-test-'));
  temporaryDirectories.push(temporaryDirectory);
  const root = path.join(temporaryDirectory, 'repository');
  const outside = path.join(temporaryDirectory, 'outside');
  await mkdir(path.join(root, 'src', 'nested'), { recursive: true });
  await mkdir(path.join(root, 'src', 'nested', 'node_modules', 'dependency'), { recursive: true });
  await mkdir(outside, { recursive: true });
  await Promise.all([
    writeFile(path.join(root, '.gitignore'), 'src/ignored.ts\n'),
    writeFile(path.join(root, '.env'), 'TOKEN=must-not-appear\n'),
    writeFile(path.join(root, 'src', 'keep.ts'), 'export const keep = true;\n'),
    writeFile(path.join(root, 'src', 'zeta.ts'), 'export const zeta = true;\n'),
    writeFile(path.join(root, 'src', 'äther.ts'), 'export const aether = true;\n'),
    writeFile(path.join(root, 'src', 'ignored.ts'), 'export const ignored = true;\n'),
    writeFile(path.join(root, 'src', 'nested', '.gitignore'), 'secret.ts\n'),
    writeFile(path.join(root, 'src', 'nested', 'keep.py'), 'def keep():\n    return True\n'),
    writeFile(path.join(root, 'src', 'nested', 'secret.ts'), 'export const secret = true;\n'),
    writeFile(path.join(root, 'src', 'nested', '.env.local'), 'NESTED_TOKEN=must-not-appear\n'),
    writeFile(path.join(root, 'src', 'nested', 'private.key'), 'must-not-appear\n'),
    writeFile(
      path.join(root, 'src', 'nested', 'node_modules', 'dependency', 'index.ts'),
      'export const dependency = true;\n',
    ),
    writeFile(path.join(root, 'src', 'unreadable.ts'), 'export const hidden = true;\n'),
    writeFile(path.join(root, 'binary.bin'), Uint8Array.from([1, 2, 0, 4])),
    writeFile(path.join(root, 'large.txt'), 'x'.repeat(256)),
    writeFile(path.join(outside, 'outside.ts'), 'export const outside = true;\n'),
  ]);
  await symlink(outside, path.join(root, 'linked-outside'), 'junction');

  const loaded = await loadConfig({
    cwd: root,
    env: { SEMANTIC_MCP_ROOT: root, SEMANTIC_MAX_FILE_BYTES: '128' },
  });
  return {
    root,
    config: {
      ...loaded,
      repository: { ...loaded.repository, include: ['**/*'], exclude: [] },
    },
  };
}

describe('repository scanner', () => {
  it('applies safety, ignore, content, size, and language rules deterministically', async () => {
    const { config } = await createFixture();
    const failingFileSystem: RepositoryFileSystem = {
      ...nodeRepositoryFileSystem,
      readFile: (filePath) =>
        filePath.endsWith(`${path.sep}unreadable.ts`)
          ? Promise.reject(new Error('simulated access denial'))
          : nodeRepositoryFileSystem.readFile(filePath),
    };

    const first = await previewRepository(config, {}, failingFileSystem);
    const second = await previewRepository(config, {}, failingFileSystem);
    expect(second).toEqual(first);
    expect(first.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'src/keep.ts', language: 'typescript' }),
        expect.objectContaining({ path: 'src/nested/keep.py', language: 'python' }),
      ]),
    );
    expect(
      first.files
        .map((file) => file.path)
        .filter((filePath) => filePath === 'src/zeta.ts' || filePath === 'src/äther.ts'),
    ).toEqual(['src/zeta.ts', 'src/äther.ts']);
    expect(first.files.map((file) => file.path)).not.toEqual(
      expect.arrayContaining([
        '.env',
        'src/ignored.ts',
        'src/nested/.env.local',
        'src/nested/private.key',
        'src/nested/secret.ts',
        'src/nested/node_modules/dependency/index.ts',
        'binary.bin',
        'large.txt',
      ]),
    );
    expect(first.skippedFiles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: '.env', reason: 'excluded' }),
        expect.objectContaining({ path: 'binary.bin', reason: 'binary' }),
        expect.objectContaining({ path: 'large.txt', reason: 'too-large' }),
        expect.objectContaining({ path: 'linked-outside', reason: 'symlink-outside-root' }),
        expect.objectContaining({ path: 'src/ignored.ts', reason: 'gitignored' }),
        expect.objectContaining({ path: 'src/nested/.env.local', reason: 'excluded' }),
        expect.objectContaining({ path: 'src/nested/private.key', reason: 'excluded' }),
        expect.objectContaining({ path: 'src/nested/node_modules', reason: 'excluded' }),
        expect.objectContaining({ path: 'src/nested/secret.ts', reason: 'gitignored' }),
        expect.objectContaining({ path: 'src/unreadable.ts', reason: 'unreadable' }),
      ]),
    );
  });

  it('supports safe repository-relative filters and rejects traversal', async () => {
    const { config } = await createFixture();
    const preview = await previewRepository(config, { paths: ['src/nested'] });
    expect(preview.files.map((file) => file.path)).toContain('src/nested/keep.py');
    expect(preview.files.map((file) => file.path)).not.toContain('src/keep.ts');
    await expect(previewRepository(config, { paths: ['../outside'] })).rejects.toThrow(
      /path traversal/,
    );
  });

  it('does not call the embedding provider during preview', async () => {
    const { config } = await createFixture();
    let embeddingCalls = 0;
    const provider: EmbeddingProvider = {
      identify: () => {
        embeddingCalls += 1;
        return Promise.resolve({
          provider: 'fake',
          baseUrl: 'http://127.0.0.1',
          model: 'fake',
          dimensions: 2,
        });
      },
      embed: () => {
        embeddingCalls += 1;
        return Promise.resolve([[1, 0]]);
      },
    };
    const preview = await createSemanticCodeService(config, provider).previewIndex();
    expect(preview.includedFileCount).toBeGreaterThan(0);
    expect(embeddingCalls).toBe(0);
  });

  it('always excludes a custom index database and its SQLite sidecars', async () => {
    const { config, root } = await createFixture();
    const databasePath = path.join(root, 'src', 'custom-index.db');
    await Promise.all([
      writeFile(databasePath, 'database-content'),
      writeFile(`${databasePath}-wal`, 'wal-content'),
      writeFile(`${databasePath}-shm`, 'shm-content'),
    ]);
    const preview = await previewRepository({ ...config, databasePath });
    expect(preview.files.map((file) => file.path)).not.toEqual(
      expect.arrayContaining([
        'src/custom-index.db',
        'src/custom-index.db-wal',
        'src/custom-index.db-shm',
      ]),
    );
    expect(preview.skippedFiles).toEqual(
      expect.arrayContaining([
        { path: 'src/custom-index.db', reason: 'excluded' },
        { path: 'src/custom-index.db-wal', reason: 'excluded' },
        { path: 'src/custom-index.db-shm', reason: 'excluded' },
      ]),
    );
  });
});
