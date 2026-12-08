export {
  IndexBusyError,
  IndexGenerationChangedError,
  IndexIdentityMismatchError,
  IndexingError,
  IndexStorageError,
  InvalidIndexIdentityError,
  InvalidVectorError,
  UnrecognizedIndexDatabaseError,
  UnsupportedIndexSchemaError,
} from './errors.js';
export { buildRepositoryIndex, getRepositoryIndexStatus, indexIdentitiesEqual } from './indexer.js';
export { readIndexStatus, SQLiteIndexStore } from './sqlite-store.js';
export { INDEX_SCHEMA_VERSION, VECTOR_FORMAT_VERSION } from './types.js';
export { decodeFloat32Vector, decodeFloat32VectorView, encodeFloat32Vector } from './vector.js';
export type {
  BuildRepositoryIndex,
  IndexBuildOptions,
  IndexBuildMode,
  IndexBuildPhase,
  IndexBuildProgress,
  IndexBuildReport,
  IndexChangeSummary,
  IndexedChunkSnapshot,
  IndexedFileSnapshot,
  IndexGenerationSnapshot,
  IndexGenerationFailure,
  IndexGenerationState,
  IndexGenerationSummary,
  IndexIdentity,
  IncrementalIndexStore,
  IndexingDependencies,
  IndexState,
  IndexStatus,
  IndexStore,
  ReusedIndexChunk,
  StoredIndexChunk,
} from './types.js';
