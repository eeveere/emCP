# Architecture

`semantic-code-mcp` keeps three explicit boundaries:

1. `src/core` contains protocol-independent capabilities such as embedding, scanning,
   chunking, indexing, storage, and retrieval.
2. `src/cli` turns command-line requests into application-service calls.
3. `src/mcp` registers thin MCP tools that call the same application service.

Revision 8 routes document, query, and diagnostic text through an explicit model-neutral embedding
profile before transport. Profile identity is durable, adaptive batching is bounded, and no core
workflow guesses behavior from a model name.

## Safety boundaries

- Only the configured embedding endpoint receives repository-derived content.
- There is no telemetry or implicit cloud fallback.
- MCP stdio writes protocol frames to stdout; all server logs go to stderr.
- Secrets are accepted for request authorization but never included in reports or logs.
- Index files live separately from source, are excluded from scanning, and use atomic generations.
- SQLite extension loading is disabled; vectors use a versioned portable Float32 blob format.

## Revision checklist

- [x] Revision 0: package, strict TypeScript, lint/format, tests, configuration, docs, CLI help.
- [x] Revision 1: embedding client, fake endpoint tests, health service, stdio MCP tools.
- [x] Revision 2: safe repository discovery and preview.
- [x] Revision 3: Result contracts, hardened DAG workflows, keyed locks, and deterministic
      line-aware extraction.
- [x] Revision 4: SQLite generations, vector blobs, and FTS5.
- [x] Revision 5: semantic retrieval.
- [x] Revision 6: incremental indexing.
- [x] Revision 7: hybrid retrieval and evaluation.
- [x] Revision 8: adaptable embedding profiles, runtime compatibility, and the OpenCode/MCP
      Inspector certification harness. See [the detailed plan](revision-8-plan.md).

## Revision 2 notes

Repository discovery canonicalizes the configured root, walks entries in sorted order, and keeps
logical repository paths separate from physical paths. Symlink targets are resolved before use;
targets outside the root and cycles are skipped. Security defaults are enforced at every directory
depth and cannot be removed accidentally by a repository config. Root and nested `.gitignore`
files are applied in scope. Preview reads eligible files only for binary detection and never calls
the embedding provider.

The preview's skipped-entry count deliberately counts pruned directory entries rather than walking
inside excluded directories merely to count their children. This avoids traversing `.git`, secret,
dependency, build, and index trees during a safety preview.

## Revision 3 notes

`Result<T, Error>` preserves typed local errors while its failure variant controls JSON
serialization. External adapters use the sanitized DTO and never serialize raw Error objects,
causes, stacks, or arbitrary enumerable properties. Expected extraction failures cross the
scan-to-extract boundary unchanged.

Workflow definitions are validated before task side effects. All task and output identifiers live
in `Map`/`Set` structures, including identifiers such as `__proto__`, `constructor`, and
`toString`. Tasks return declared output records in a Result; the task context has no event emitter
or mutable error-message channel. Per-task hooks run before global hooks. Subscribers use a small
in-process dispatcher rather than `node:events`; dispatch is non-blocking and thrown or rejected
subscriber work is isolated. Independent DAG tasks share no global mutex, and `KeyedLock` queues
only executions with equal keys.

Extraction consumes the full scanner report, not the presentation-only index preview. It produces
stable IDs, normalized content, one-based line spans, local token estimates, and embedding text,
but sends nothing to the embedding provider. Repository paths use locale-independent code-unit
ordering. Empty and whitespace-only regions produce no chunks, and CLI/MCP JSON previews project
metadata rather than source content.

## Revision 4 notes

The first persistent backend uses Node's built-in SQLite API with foreign keys, WAL mode, a
schema-version gate, strict tables, and FTS5. It refuses to migrate a nonempty unrecognized database.
Repository source and embedding text remain local in the configured database; only embedding text is
sent to the explicitly configured endpoint.

Builds write into a single `building` generation. Each vector is validated against the measured
dimension and encoded as little-endian Float32 data. Activation supersedes the previous active
generation and promotes the new generation in one transaction. Failed and cancelled builds delete
their partial file/chunk rows while leaving the prior active generation intact. An in-process keyed
lock serializes equal database paths, and the database records the owner PID to reject a live
cross-process builder.

The identity includes repository root, provider, endpoint, model, dimensions, chunker,
embedding-text format, and vector format. An incompatible replacement requires explicit force.
Index status is read-only, does not create the database, and never contacts the embedding endpoint.

## Revision 5 notes

Search validates the query, result limit, path filters, configured repository root, and complete
embedding identity before ranking. An absent active generation fails locally without endpoint
traffic. A building generation does not block reads from the prior active generation, and a search
uses one captured generation identifier throughout its read.

The default backend decodes portable Float32 vectors and computes exact cosine similarity without a
loadable SQLite extension. A public vector-search interface permits a future native or approximate
backend without changing the service contract. Equal scores use persisted sequence as the stable
tie-breaker. Results expose local source chunks and line spans, but omit vectors and embedding text.

## Revision 6 notes

Every index operation still scans and extracts a complete requested snapshot. When the active
generation has the same full index identity, exact chunk metadata and embedding text are compared
locally. Unchanged vectors are copied into the replacement generation with their new deterministic
sequence; only new or changed embedding inputs are sent to the configured endpoint. Renames are
delete-plus-add because repository paths are part of both chunk IDs and embedding text.

An identical snapshot is a no-op: the active generation ID is retained and no content embedding is
requested, although provider identification still probes the endpoint. `--force` disables all
reuse and performs a full re-embed. A filtered `--path` or MCP `paths` build continues to mean a
complete replacement snapshot of that selected scope, so files outside the scope are not retained.

Vector reuse is guarded twice: planning requires exact current chunk equality and storage requires
complete generation identity, source state, vector length, and exact stored metadata. Beginning a
generation also verifies that the active generation has not changed since planning. Copied chunks
participate in the same FTS triggers and failure cleanup as newly embedded chunks, preserving atomic
activation and rollback.

Superseded generations remain stored because an in-flight Revision 5 search may have captured one.
Consequently, removed source can remain in the local database and repeated builds can grow it;
Revision 6 does not claim secure erasure or prune generations concurrently with readers.

## Revision 7 notes

Hybrid search obtains semantic candidates from exact cosine ranking and lexical candidates from the
active generation's FTS5 rows. Both pools are at least as large as the requested result limit and
are otherwise controlled by `semanticCandidates` and `lexicalCandidates`. Lexical query terms are
quoted and path constraints are parameterized. Both retrievers use the same captured generation ID,
including while a replacement generation is being built or activated.

Equal-weight reciprocal-rank fusion with constant 60 combines the lists. The normalized public
score is bounded from 0 to 1, while optional raw score and rank fields retain the evidence from each
retriever. Persisted sequence is the final deterministic tie-breaker. A lexical match is additional
ranking evidence rather than an availability fallback, so provider identity validation and query
embedding remain required.

The exported offline evaluator consumes case IDs, queries, relevant chunk IDs, and retrieved chunk
IDs. It reports per-case and mean Hit@K, Precision@K, Recall@K, reciprocal rank, average precision,
and binary nDCG. Evaluation is pure, deterministic, and performs no storage or network access.

## Revision 8 notes

The embedding pipeline has three explicit purposes: `document`, `query`, and `diagnostic`. The
default `generic@1` profile is an identity transformation. `nomic-v1.5@1` and user-defined custom
prefix profiles use the same public adapter contract; extraction, transport, storage, CLI, and MCP
contain no model-name detection.

Schema version 2 stores the profile ID, version, and SHA-256 transformation fingerprint with each
generation. Known version 1 databases migrate transactionally to `generic@1` without rewriting
vectors. Profile changes block incremental reuse and query embedding until a forced replacement is
activated.

The OpenAI-compatible provider distinguishes transient, authentication, malformed-response,
aggregate capacity, and per-input context failures. Recognized multi-input capacity failures split
deterministically while preserving order and cancellation. A single rejected input is terminal.
Public diagnostics whitelist profile identity, configured limits, split counts, and successful
batch sizes; custom prefixes, raw endpoint bodies, prepared inputs, source, credentials, and vectors
are excluded.
