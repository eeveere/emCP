# Architecture decision log

## ADR-001: Separate core, CLI, and MCP boundaries

Accepted. Core services have no MCP dependency. CLI and MCP handlers perform validation and
presentation only. This lets custom applications import the same service API.

## ADR-002: Official MCP TypeScript SDK v2

Accepted 2026-08-14. Pin `@modelcontextprotocol/server` 2.0.0. The official v2 documentation
uses `McpServer.registerTool` with Standard Schema objects and `serveStdio` for local servers.
The split v2 server package replaces the older monolithic package for new projects. The server
remains compatible with legacy-era clients by using the documented stdio entry point defaults.

## ADR-003: Portable vectors before native ANN

Accepted. SQLite stores little-endian Float32 vectors as versioned blobs and will use an injected
vector-search interface. No native SQLite vector extension is required or enabled.

## ADR-004: Embedding identity is learned, not assumed

Accepted. A dimension probe validates the actual endpoint response. Repository root, provider,
model, endpoint, dimensions, embedding-text format, chunker version, and vector format form the
persistent index identity.

## ADR-005: Canonical physical paths with stable logical paths

Accepted. Scanner output always uses normalized repository-relative `/` paths, while filesystem
access uses canonical physical paths. Symlink targets must remain beneath the canonical root, and
visited canonical directories prevent cycles. This preserves useful symlinks inside a repository
without allowing an index operation to escape it.

## ADR-006: Pure-JavaScript ignore matching

Accepted. Pin `ignore` for scoped `.gitignore` semantics and `picomatch` for repository include and
exclude globs. Security defaults are applied at all directory depths before user patterns. This is
portable on Windows and WSL and adds no native installation requirement.

## ADR-007: Explicit Result boundaries for orchestration

Accepted. Expected workflow and extraction failures use `Result<T, Error>` and
`AsyncResult<T>`. Failure Results keep the original Error in memory but own JSON serialization,
which emits only sanitized name, message, code, and redacted details. Existing low-level embedding
and scanner primitives retain their established throwing contracts; application adapters unwrap
the new boundary explicitly.

## ADR-008: Validated DAG workflows with keyed serialization

Accepted. A workflow validates all task identifiers, dependencies, cycles, and output ownership
before execution. Independent tasks may overlap. Operations that share a resource select a lock
key, and only equal keys serialize. Hooks are awaited in task-then-global order. Subscribers are
observational, dispatched without `node:events`, and isolated from the workflow result.

## ADR-009: Deterministic line-aware extraction

Accepted. Revision 3 uses a versioned local token estimator and complete-line overlap. Oversized
single lines split at estimated-token boundaries so no chunk exceeds the configured maximum. Chunk
content and line endings are normalized before stable IDs and embedding text are produced.

## ADR-010: Built-in SQLite with atomic active generations

Accepted. Revision 4 uses `node:sqlite`, raises the runtime floor to Node 22.13, disables extension
loading, and requires built-in FTS5. Index batches may commit incrementally into a non-active
generation, but the active-generation switch is one transaction. A failed build deletes partial
content and cannot displace the previous active generation. A configured database with an
unrecognized nonempty schema is never modified.

## ADR-011: Exact semantic retrieval behind a vector-search interface

Accepted. Revision 5 reads portable vectors from one captured active generation and ranks them with
exact cosine similarity. Descending score and ascending stored sequence define deterministic order.
The backend is injected through a protocol-independent interface so a future native or approximate
implementation does not change the application, CLI, or MCP contract. Searches validate provider,
endpoint, model, and dimensions against the generation before using the query vector.

Amended after 0.7.0: a provider that implements the optional `describe()` (the built-in
OpenAI-compatible provider does) has provider, endpoint, and model checked locally before any
request, and its dimensions checked from the query vector itself, so a search sends one embedding
request instead of a dimension probe plus the query. A dimension mismatch still fails with
`RetrievalIdentityMismatchError` before ranking. Providers without `describe()` keep the probe.
Index builds and health checks still probe, as ADR-004 describes.

## ADR-012: Exact-chunk reuse inside complete atomic generations

Accepted. Revision 6 continues to build complete replacement generations, but copies a vector from
the captured active generation when the complete index identity and current stored chunk metadata,
content, and embedding text match exactly. Reused chunks receive their sequence from the current
deterministic scan rather than retaining an old sequence. An identical snapshot creates no new
generation; explicit force always re-embeds. Path filters retain their established selected-snapshot
meaning and are not partial updates.

## ADR-013: Reciprocal-rank hybrid retrieval and offline evaluation

Accepted. Revision 7 reads FTS5 and exact-cosine candidates from the same captured active
generation, then combines their ranks with equal-weight reciprocal-rank fusion and a fixed constant
of 60. Rank fusion avoids treating incomparable cosine and BM25 score scales as interchangeable.
The public fused score is normalized to 0 through 1, and stored chunk sequence resolves final ties.
Provider identity validation and query embedding remain required; lexical search is evidence, not
an endpoint-failure fallback.

Binary relevance evaluation is a pure library function over relevant and retrieved chunk IDs. It
reports Hit@K, Precision@K, Recall@K, MRR, MAP@K, and nDCG@K without reading the index or contacting
an embedding provider, making evaluation sets repeatable and safe to run offline.

## ADR-014: Explicit embedding purposes and durable profile identity

Accepted. Revision 8 separates input preparation from transport. Indexing, querying, and
diagnostics declare their purpose to a replaceable profile; the OpenAI-compatible provider only
sends prepared text and validates vectors. `generic`, `nomic-v1.5`, and `custom` are implementations
of the same contract, and model identifiers never trigger hidden behavior.

Profile ID, version, and a SHA-256 fingerprint of vector-affecting transformations are stored with
each generation. Schema version 1 means the historical identity transformation and migrates to
`generic@1`. A profile mismatch prevents vector reuse and semantic search until an explicit forced
replacement is activated.

Recognized aggregate capacity errors may split a multi-input request into deterministic halves.
This fallback is bounded at one input and is separate from transient retry. Authentication,
unrecognized client errors, malformed vectors, and single-input context overflow remain terminal.
Diagnostics are copied through a whitelist before they cross a CLI or MCP boundary.

## Unresolved limitations

- Semantic retrieval is an exact linear scan; large-repository acceleration is not implemented yet.
- Estimated token counts are deterministic but do not claim exact parity with a model tokenizer.
- The local token estimator is not a model tokenizer; `EMBEDDING_MAX_INPUT_TOKENS` is an operator
  preflight hint and the endpoint remains authoritative.
- Health performs one embedding request; the dedicated index-status operation performs none.
- Superseded generations retain local source for safe in-flight reads; pruning and secure erasure
  require a reader-aware retention design.
