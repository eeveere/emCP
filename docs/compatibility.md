# Compatibility

Version 0.2.x kept a one-release set of source aliases while callers adopted the explicit Revision 3
names. As announced, version 0.3.0 removed those aliases; they remain absent in 0.8.0. Use the
replacements below.

| Removed 0.2.x name           | 0.3.0 name                       |
| ---------------------------- | -------------------------------- |
| `Workflow`                   | `WorkflowEngine`                 |
| `WorkflowRunner`             | `WorkflowEngine`                 |
| `KeyedMutex`                 | `KeyedLock`                      |
| `createWorkflow`             | `defineWorkflow`                 |
| `executeWorkflow`            | `runWorkflow`                    |
| `Task`                       | `WorkflowTask`                   |
| `TaskContext`                | `WorkflowTaskContext`            |
| `DuplicateTaskError`         | `DuplicateWorkflowTaskError`     |
| `MissingTaskDependencyError` | `MissingWorkflowDependencyError` |
| `UndeclaredOutputError`      | `UndeclaredWorkflowOutputError`  |
| `DuplicateNodeError`         | `DuplicateGraphNodeError`        |
| `MissingDependencyError`     | `MissingGraphDependencyError`    |
| `CycleDetectedError`         | `GraphCycleError`                |
| `chunkFile`                  | `extractScannedFile`             |
| `extractRepository`          | `scanAndExtractRepository`       |

Task implementations return `Result<WorkflowData | undefined, Error>`, declare every output key,
and use `onSuccess`/`onError` hooks or workflow subscribers for observability. The removed aliases
are no longer exported from the package root.

Version 0.5.0 adds optional incremental-index fields to `IndexBuildReport`; built-in index operations
always emit them. Existing report consumers remain source-compatible, while consumers that inspect
`mode`, `generationChanged`, or `changes` can distinguish a full build, changed incremental build,
and no-op refresh.

Version 0.6.0 changes the built-in search ranking from cosine-only to hybrid semantic/lexical
reciprocal-rank fusion. Existing `SemanticSearchReport` and `SemanticSearchResult` members remain;
new strategy, candidate-count, raw-score, and retriever-rank members are optional for source
compatibility and are always emitted when applicable by the built-in search. The existing `score`
field is now a normalized fused score rather than raw cosine similarity. Consumers that need the
cosine value should read `semanticScore`.

Version 0.7.0 adds optional profile identity to `IndexIdentity` and optional embedding-operation
summaries to health, index-build, and search reports. Built-in operations emit them consistently.
The default `generic@1` input transformation preserves earlier behavior, and writable access
transactionally migrates known schema version 1 databases to schema version 2. Read-only status can
still describe a version 1 database without modifying it. Selecting another profile intentionally
makes the old generation incompatible and requires a forced rebuild.

Version 0.8.0: `EmbeddingProvider` gains an optional `describe()` method, and
`OpenAICompatibleEmbeddingProvider` implements it. Custom providers need no change. With it, search
no longer sends a dimension probe before the query embedding, so each search makes one embedding
request instead of two. A query vector whose length differs from the index now returns
`RetrievalIdentityMismatchError` (previously `InvalidSemanticVectorError`); non-finite query values
still return `InvalidSemanticVectorError`.

Version 0.8.0: search reads stored vectors as `Float32Array` views instead of copying each value into
a JavaScript array, which removes most of the per-search cost on large indexes. The new exported
type `VectorValues` (`readonly number[] | Float32Array`) is now the type of
`StoredSemanticChunk.vector`, `VectorSearchCandidate.vector`, and the `queryVector` parameter of
`VectorSearchEngine.search`. A custom vector-search engine should use only indexing, `length`, and
iteration on vectors; array-only methods such as `concat` or `map` returning `number[]` are not
available on `Float32Array`. `decodeFloat32Vector` is unchanged; `decodeFloat32VectorView` is new.
Scores and rankings are unchanged, because the stored values were already Float32.
