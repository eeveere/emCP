# Revision 8 plan: adaptable embeddings and integration certification

Status: implemented for version 0.7.0. Automated conformance is complete; the machine-specific live
Inspector/OpenCode run follows the [certification checklist](revision-8-certification.md).

## Outcome

Revision 8 makes embedding behavior explicit, model-neutral, and testable. Indexing and retrieval
must express whether text is a document, query, or diagnostic input without knowing which model or
transport will process it. Model-specific conventions become replaceable profiles rather than
conditions embedded in core workflows.

The revision also completes the original OpenCode and MCP Inspector verification milestone against
a real embedding server. Runtime compatibility work is limited to bounded request adaptation and
clear diagnostics; emCP will not install, launch, or manage model servers.

## Architectural principles

- Never infer behavior from a model ID or repository name.
- Keep input semantics separate from HTTP transport, indexing, extraction, and retrieval.
- Treat model profiles as data implementing a public contract, not hard-coded branches.
- Preserve the existing generic OpenAI-compatible behavior unless a profile is explicitly selected.
- Make every vector-affecting setting part of persistent index identity.
- Prefer declared capabilities and bounded fallbacks over unbounded trial and error.
- Keep CLI and MCP adapters thin; no protocol-specific behavior belongs in core retrieval.

## Scope

### 1. Purpose-aware embedding contract

Add an embedding input purpose with these initial values:

- `document`: repository chunks written to the durable index.
- `query`: user search text compared with indexed vectors.
- `diagnostic`: dimension probes and explicit connectivity tests.

Introduce a protocol-independent input adapter that receives text and purpose and returns the exact
text sent to the embedding provider. Indexing, search, health, and embedding diagnostics must call
the adapter explicitly. The low-level provider remains responsible only for transporting prepared
inputs and validating vectors.

The adapter contract must support synchronous or asynchronous implementations, preserve input
order, return typed Results for expected failures, and never receive repository paths or content
except through the text already authorized for embedding.

### 2. Model-neutral profiles

Ship these profiles as conformance examples:

- `generic`: identity transformation and the compatibility default.
- `nomic-v1.5`: document/query task prefixes required by that model family.
- `custom`: user-provided document, query, and diagnostic prefixes with no source changes.

Nomic support must be implemented through the same public profile contract available to other
models. No core module may switch on `nomic`, a Hugging Face repository, or any other model-name
substring.

Profiles have a stable ID, version, purpose transformations, and optional declared capabilities.
Future profiles may support models such as E5, BGE, EmbeddingGemma, or hosted OpenAI-compatible
models without modifying indexing or retrieval orchestration.

### 3. Configuration and validation

Add explicit configuration for:

- selected profile ID, defaulting to `generic`;
- optional custom purpose prefixes;
- optional declared maximum batch inputs;
- optional declared maximum tokens per input when the operator knows the endpoint limit;
- adaptive batch fallback, enabled by default for recognized capacity failures.

Configuration must reject unknown profiles, incomplete custom profiles, unsafe numeric values, and
ambiguous combinations. Reports may expose the profile ID and capability numbers, but never API
keys, authorization headers, or full custom prefix text.

Environment names and JSON shape will be finalized during implementation. Configuration parsing
must remain centralized and covered by strict tests.

### 4. Persistent identity and migration

Extend index identity with a versioned embedding-input contract containing at least:

- profile ID and profile version;
- a deterministic fingerprint of all vector-affecting transformations;
- document and query purpose semantics;
- existing provider, endpoint, model, dimensions, chunker, embedding-text, and vector versions.

Changing the effective input contract must make the active generation incompatible and require an
explicit full rebuild. Incremental reuse is allowed only when the complete new identity matches.
Search must reject a query profile that does not match the active document profile.

Upgrade known schema version 1 databases transactionally. Existing generations become
`generic@1`, preserving their current meaning without an automatic rebuild. Unknown or malformed
schemas remain untouched and fail safely.

### 5. Adaptive OpenAI-compatible batching

Classify endpoint failures into at least:

- transient transport or server failures;
- multi-input batch-capacity failures;
- individual context-limit failures;
- authentication/configuration failures;
- malformed responses.

When a multi-input request receives a recognized capacity failure, split it deterministically and
retry smaller batches while preserving vector order. Stop at a single input. A rejected individual
input must return a typed error with safe endpoint details and must not loop or be silently skipped.

Fallbacks must be cancellation-aware, bounded, and independently tested from transient retry logic.
They must not classify every HTTP 400 as a batch problem or hide a bad model, invalid API key, or
unsupported endpoint.

### 6. Diagnostics and observability

Extend existing health, status, progress, CLI, and MCP reports only with optional fields. Useful
diagnostics include:

- effective embedding profile and version;
- configured request batch size;
- declared capability limits;
- whether adaptive splitting occurred and the final successful batch sizes;
- clear distinction between per-input context overflow and aggregate batch capacity.

Do not add a competing MCP tool unless the existing health, embedding-test, index, and status tools
cannot represent the information safely. Logs remain on stderr and must not include repository
content, embedding input text, credentials, or raw vectors.

### 7. Evaluation and compatibility matrix

Add deterministic fake providers that enforce different purpose conventions and batch behaviors.
The normal offline suite must cover:

- generic, Nomic-style, and custom profiles through one contract;
- document/query separation and diagnostic behavior;
- identity mismatch, migration, force rebuild, and incremental reuse;
- deterministic batch splitting, output order, cancellation, and terminal single-input failures;
- hostile provider/profile outputs and JSON-safe error serialization;
- unchanged CLI and MCP tool names and existing response fields.

Add an optional live certification suite for a locally managed llama.cpp server. It must be gated by
environment variables and excluded from normal tests. The initial documented fixture is Nomic Embed
v1.5 Q8, but the harness must accept any configured model/profile pair.

Use a small checked-in relevance set with Revision 7's offline evaluator. Record metrics by profile
rather than asserting that one model family is universally best. Gate only deterministic contract
properties by default; live relevance thresholds must tolerate explicitly documented model changes.

### 8. OpenCode and MCP Inspector certification

Complete the original Revision 8 milestone on Windows and document the equivalent WSL procedure:

1. Start a locally managed embedding endpoint from a local model file.
2. Run health and embedding diagnostics.
3. Build a fresh index and verify its identity/profile.
4. Repeat an unchanged index and confirm zero document embeddings.
5. Modify, add, delete, and rename files and verify incremental counters.
6. Run conceptual, exact-term, and mixed hybrid searches.
7. Verify cancellation and sanitized failures.
8. Connect with MCP Inspector and call every registered tool.
9. Connect from OpenCode and confirm tool discovery and successful invocation.
10. Restart every process and confirm durable status and search behavior.

Store the checklist and expected safe outputs in documentation. Do not commit machine paths, source
content from private repositories, API keys, vectors, or generated index databases.

## Compatibility requirements

- Preserve `EmbeddingProvider.embed`, `searchRepository`, `buildRepositoryIndex`, CLI command names,
  MCP tool names, and existing required report fields.
- Add new public fields as optional while built-in implementations emit them consistently.
- Default `generic@1` behavior must preserve existing installations.
- Selecting a vector-affecting profile is an explicit operation and requires a compatible index or
  `rebuild --force`.
- A provider/profile extension must be implementable without importing CLI or MCP packages.

## Non-goals

- Automatically selecting a profile from a model name.
- Downloading, starting, stopping, or updating model servers.
- Shipping a model tokenizer for every supported embedding family.
- Approximate nearest-neighbor indexing.
- Superseded-generation pruning or secure erasure.
- Adding model-specific behavior directly to extraction, SQLite, CLI, or MCP handlers.
- Treating lexical retrieval as a silent fallback for an invalid semantic configuration.

## Implementation sequence

1. Define purpose, profile, capability, and prepared-input contracts with unit tests.
2. Add generic, Nomic-style, and custom profile implementations.
3. Route diagnostic, document, and query inputs through the selected profile.
4. Extend identity and implement the known-schema migration.
5. Add classified adaptive batching and terminal error handling.
6. Extend safe reports and presentation adapters.
7. Add migration, indexing, retrieval, cancellation, and adversarial integration tests.
8. Add the optional model-neutral live certification harness.
9. Complete OpenCode and MCP Inspector verification and update release documentation.

Each stage must keep typecheck, lint, formatting, offline tests, and build green. Storage migration
must be verified against copied fixtures before live certification.

## Acceptance criteria

- [x] Indexing, search, and diagnostics identify embedding purpose explicitly.
- [x] Core behavior contains no model-name detection.
- [x] Generic, Nomic-style, and custom profiles use the same public adapter contract.
- [x] Existing databases migrate to `generic@1` without vector changes.
- [x] Profile changes cannot reuse incompatible vectors or search an incompatible index.
- [x] Recognized multi-input capacity failures split deterministically and preserve result order.
- [x] Individual context overflow returns one clear typed failure without repeated retries.
- [x] Cancellation stops retries and leaves the prior active generation unchanged.
- [x] Reports and logs reveal no input text, repository content, secrets, or vectors.
- [x] All existing CLI commands and MCP tools remain compatible.
- [x] Offline tests exercise at least three distinct profile behaviors.
- [x] The live harness accepts arbitrary configured model/profile pairs.
- [ ] Nomic v1.5 Q8 passes the initial Windows llama.cpp certification fixture.
- [ ] MCP Inspector and OpenCode complete the documented end-to-end checklist.
- [x] Typecheck, lint, formatting, complete offline tests, build, and export smoke tests pass.

## Deferred candidates for Revision 9 and later

Choose later revisions from measured behavior after certification: native tokenizer adapters,
additional transports such as Ollama-specific APIs, ANN acceleration, reader-aware generation
retention, and secure erasure. None should weaken the model-neutral contracts introduced here.
