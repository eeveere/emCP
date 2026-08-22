import { createHash } from 'node:crypto';
import { err, ok, type Result } from '../result/index.js';
import { InvalidChunkingOptionsError } from './errors.js';
import { CHUNKER_VERSION, type ChunkingOptions, type ExtractedChunk } from './types.js';
import type { ScannedFile } from '../scanning/index.js';

interface LineFragment {
  line: number;
  content: string;
  tokenCount: number;
}

interface TokenSpan {
  start: number;
  end: number;
}

const TOKEN_PATTERN = /[\p{L}\p{N}_]+|[^\s]/gu;

function tokenSpans(content: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  for (const match of content.matchAll(TOKEN_PATTERN)) {
    const start = match.index;
    const token = match[0];
    spans.push({ start, end: start + token.length });
  }
  return spans;
}

export function estimateTokenCount(content: string): number {
  return tokenSpans(content).length;
}

function validateOptions(options: ChunkingOptions): Result<ChunkingOptions> {
  const integers = [options.targetTokens, options.maximumTokens, options.overlapTokens];
  if (integers.some((value) => !Number.isInteger(value))) {
    return err(new InvalidChunkingOptionsError('Chunk token limits must be integers'));
  }
  if (options.targetTokens <= 0 || options.maximumTokens <= 0 || options.overlapTokens < 0) {
    return err(new InvalidChunkingOptionsError('Chunk token limits must be positive'));
  }
  if (options.maximumTokens < options.targetTokens) {
    return err(
      new InvalidChunkingOptionsError(
        'maximumTokens must be greater than or equal to targetTokens',
      ),
    );
  }
  if (options.overlapTokens >= options.maximumTokens) {
    return err(new InvalidChunkingOptionsError('overlapTokens must be less than maximumTokens'));
  }
  return ok(options);
}

function fragmentLongLine(line: string, lineNumber: number, maximumTokens: number): LineFragment[] {
  const spans = tokenSpans(line);
  if (spans.length <= maximumTokens) {
    return [{ line: lineNumber, content: line, tokenCount: spans.length }];
  }
  const fragments: LineFragment[] = [];
  let characterStart = 0;
  for (let tokenStart = 0; tokenStart < spans.length; tokenStart += maximumTokens) {
    const tokenEnd = Math.min(tokenStart + maximumTokens, spans.length);
    const lastSpan = spans[tokenEnd - 1];
    const characterEnd = tokenEnd === spans.length ? line.length : (lastSpan?.end ?? line.length);
    fragments.push({
      line: lineNumber,
      content: line.slice(characterStart, characterEnd),
      tokenCount: tokenEnd - tokenStart,
    });
    characterStart = characterEnd;
  }
  return fragments;
}

function toFragments(content: string, maximumTokens: number): LineFragment[] {
  if (content.length === 0) return [];
  const lines = content.split(/\r\n|\r|\n/);
  return lines.flatMap((line, index) => fragmentLongLine(line, index + 1, maximumTokens));
}

function joinFragments(fragments: readonly LineFragment[]): string {
  let content = '';
  let previousLine: number | undefined;
  for (const fragment of fragments) {
    if (previousLine !== undefined && fragment.line !== previousLine) content += '\n';
    content += fragment.content;
    previousLine = fragment.line;
  }
  return content;
}

function stableChunkId(
  path: string,
  ordinal: number,
  startLine: number,
  endLine: number,
  content: string,
): string {
  const digest = createHash('sha256')
    .update(path)
    .update('\0')
    .update(String(ordinal))
    .update('\0')
    .update(content)
    .digest('hex')
    .slice(0, 24);
  return `${path}:${startLine}-${endLine}:${digest}`;
}

function nextStartWithOverlap(
  fragments: readonly LineFragment[],
  start: number,
  end: number,
  overlapTokens: number,
): number {
  if (overlapTokens === 0 || end >= fragments.length) return end;
  let overlapStart = end;
  let overlap = 0;
  while (overlapStart > start + 1) {
    const candidate = fragments[overlapStart - 1];
    if (!candidate || overlap + candidate.tokenCount > overlapTokens) break;
    overlap += candidate.tokenCount;
    overlapStart -= 1;
  }
  return overlapStart < end ? overlapStart : end;
}

export function extractScannedFile(
  file: ScannedFile,
  options: ChunkingOptions,
): Result<readonly ExtractedChunk[]> {
  const validOptions = validateOptions(options);
  if (!validOptions.ok) return validOptions;
  const fragments = toFragments(file.content, options.maximumTokens);
  if (fragments.length === 0 || file.content.trim() === '') return ok([]);

  const chunks: ExtractedChunk[] = [];
  let start = 0;
  while (start < fragments.length) {
    while (start < fragments.length && fragments[start]?.tokenCount === 0) start += 1;
    if (start >= fragments.length) break;
    let end = start;
    let tokenCount = 0;
    while (end < fragments.length) {
      const fragment = fragments[end];
      if (!fragment) break;
      if (end > start && tokenCount + fragment.tokenCount > options.maximumTokens) break;
      tokenCount += fragment.tokenCount;
      end += 1;
      if (tokenCount >= options.targetTokens) break;
    }
    if (end === start) end += 1;
    const selected = fragments.slice(start, end);
    const first = selected[0];
    const last = selected[selected.length - 1];
    if (!first || !last) break;
    const content = joinFragments(selected);
    const ordinal = chunks.length;
    const embeddingText = [
      `path: ${file.path}`,
      `language: ${file.language}`,
      `lines: ${first.line}-${last.line}`,
      '',
      content,
    ].join('\n');
    if (tokenCount === 0) {
      start = end;
      continue;
    }
    chunks.push({
      id: stableChunkId(file.path, ordinal, first.line, last.line, content),
      ordinal,
      path: file.path,
      language: file.language,
      startLine: first.line,
      endLine: last.line,
      tokenCount,
      content,
      embeddingText,
    });
    const next = nextStartWithOverlap(fragments, start, end, options.overlapTokens);
    start = next > start ? next : end;
  }
  return ok(chunks);
}

export class LineAwareFileExtractor {
  public extract(file: ScannedFile, options: ChunkingOptions): Result<readonly ExtractedChunk[]> {
    return extractScannedFile(file, options);
  }

  public readonly version = CHUNKER_VERSION;
}
