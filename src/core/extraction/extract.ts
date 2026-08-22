import { createHash } from 'node:crypto';
import type { RuntimeConfig } from '../../config/index.js';
import { asError, err, ok, type AsyncResult } from '../result/index.js';
import { scanRepository } from '../scanning/index.js';
import { LineAwareFileExtractor } from './line-aware.js';
import {
  CHUNKER_VERSION,
  type ChunkingOptions,
  type ExtractionDependencies,
  type ExtractionReport,
  type ExtractionSummary,
  type FileExtraction,
  type FileExtractor,
  type ScanAndExtractOptions,
} from './types.js';
import type { ScanReport } from '../scanning/index.js';

export async function extractScanReport(
  scan: ScanReport,
  options: ChunkingOptions,
  extractor: FileExtractor = new LineAwareFileExtractor(),
): AsyncResult<ExtractionReport> {
  const files: FileExtraction[] = [];
  const chunks = [];
  for (const file of scan.files) {
    let result;
    try {
      result = await extractor.extract(file, options);
    } catch (error) {
      return err(asError(error));
    }
    if (!result.ok) return result;
    const fileChunks = [...result.value];
    files.push({
      path: file.path,
      language: file.language,
      size: file.size,
      contentHash: createHash('sha256').update(file.content).digest('hex'),
      chunks: fileChunks,
    });
    chunks.push(...fileChunks);
  }
  return ok({
    repositoryRoot: scan.root,
    scannedFileCount: scan.files.length,
    extractedFileCount: files.length,
    chunkCount: chunks.length,
    chunkerVersion: CHUNKER_VERSION,
    files,
    chunks,
    skippedFiles: scan.skipped,
    warnings: scan.warnings,
  });
}

export async function scanAndExtractRepository(
  config: RuntimeConfig,
  options: ScanAndExtractOptions = {},
  dependencies: ExtractionDependencies = {},
): AsyncResult<ExtractionReport> {
  let scan: ScanReport;
  try {
    scan = await scanRepository(config, options, dependencies.fileSystem);
  } catch (error) {
    return err(asError(error));
  }
  return extractScanReport(scan, config.repository.chunking, dependencies.extractor);
}

export function summarizeExtractionReport(
  report: ExtractionReport,
  maximumChunks = report.chunks.length,
): ExtractionSummary {
  const limit = Math.max(0, Math.min(Math.trunc(maximumChunks), report.chunks.length));
  const chunks = report.chunks.slice(0, limit).map((chunk) => ({
    id: chunk.id,
    ordinal: chunk.ordinal,
    path: chunk.path,
    language: chunk.language,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    tokenCount: chunk.tokenCount,
  }));
  return {
    repositoryRoot: report.repositoryRoot,
    scannedFileCount: report.scannedFileCount,
    extractedFileCount: report.extractedFileCount,
    chunkCount: report.chunkCount,
    chunkerVersion: report.chunkerVersion,
    chunks,
    truncatedChunkCount: report.chunks.length - chunks.length,
    skippedFiles: report.skippedFiles,
    warnings: report.warnings,
  };
}
