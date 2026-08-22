# Configuration

Configuration is loaded from environment variables and optional `semantic-code.json` in the
repository root. Invalid values fail startup with a field-specific message.

| Variable                      | Default                    | Meaning                                                      |
| ----------------------------- | -------------------------- | ------------------------------------------------------------ |
| `SEMANTIC_MCP_ROOT`           | current directory          | Repository root                                              |
| `SEMANTIC_MCP_DB`             | `.semantic-index/index.db` | Database path, relative to root unless absolute              |
| `EMBEDDING_BASE_URL`          | `http://127.0.0.1:8081/v1` | OpenAI-compatible API base                                   |
| `EMBEDDING_MODEL`             | `embedding-model`          | Model identifier sent to the endpoint                        |
| `EMBEDDING_API_KEY`           | unset                      | Optional bearer token; never logged                          |
| `EMBEDDING_PROFILE`           | `nomic-v1.5`                  | `generic`, `nomic-v1.5`, or `custom`                         |
| `EMBEDDING_DOCUMENT_PREFIX`   | unset                      | Required document prefix when profile is `custom`            |
| `EMBEDDING_QUERY_PREFIX`      | unset                      | Required query prefix when profile is `custom`               |
| `EMBEDDING_DIAGNOSTIC_PREFIX` | unset                      | Required diagnostic prefix when profile is `custom`          |
| `EMBEDDING_BATCH_SIZE`        | `8`                        | Preferred inputs per request                                 |
| `EMBEDDING_MAX_BATCH_INPUTS`  | unset                      | Optional declared endpoint input-count limit                 |
| `EMBEDDING_MAX_INPUT_TOKENS`  | unset                      | Optional approximate preflight limit for each prepared input |
| `EMBEDDING_ADAPTIVE_BATCHING` | `true`                     | Split recognized capacity failures into smaller requests     |
| `EMBEDDING_TIMEOUT_MS`        | `120000`                   | Per-request timeout                                          |
| `SEMANTIC_MAX_FILE_BYTES`     | `1048576`                  | Scanner and extractor file-size ceiling                      |
| `SEMANTIC_LOG_LEVEL`          | `info`                     | trace/debug/info/warn/error/silent                           |

`semantic-code.json` supports `include`, `exclude`, `chunking`, and `search` sections using the
shape shown in `.env.example` and the README. Default exclusions include Git metadata, dependency
and build output, index data, environment files, credentials, secrets, and common private-key
extensions. These security defaults apply at every directory depth and remain active when custom
exclusions are supplied.

The database and parent directory are created only by an index build; status checks are read-only.
The database contains local source chunks, embedding text, FTS5 terms, and Float32 vector blobs.
Point `SEMANTIC_MCP_DB` only at a dedicated file: a nonempty database with an unrecognized schema is
refused rather than modified. SQLite extension loading is disabled.

Embedding endpoint URLs must use HTTP or HTTPS and cannot contain username/password credentials.
Use `EMBEDDING_API_KEY` when authorization is required so credentials never enter index identity or
status output.

The `generic` profile sends text unchanged and preserves pre-0.7 behavior. `nomic-v1.5` sends
documents with `search_document: ` and queries or diagnostics with `search_query: `. This selection
is explicit: emCP never guesses a profile from `EMBEDDING_MODEL`. `custom` requires all three prefix
variables, including an empty value when no prefix is desired for one purpose. Prefix text is hashed
into the persistent profile fingerprint but is never returned in reports.

Profile ID, profile version, and transformation fingerprint are part of index identity. After any
profile or custom-prefix change, run `semantic-code-mcp rebuild --force`. Search refuses to combine a
query profile with an index created by another input contract.

`EMBEDDING_MAX_BATCH_INPUTS` caps the number of array entries sent at once. The optional token limit
uses emCP's deterministic estimator and is a conservative operator declaration, not a replacement
for the model tokenizer. On recognized physical-batch or aggregate context failures, adaptive
batching halves the request deterministically and preserves output order. Authentication errors,
unrecognized HTTP 400 responses, and malformed vectors are never treated as capacity failures. A
single oversized input returns a terminal `input-too-large` error.

Chunking values are local deterministic estimates. `maximumTokens` must be at least
`targetTokens`, and `overlapTokens` must be smaller than `maximumTokens`. A model-specific tokenizer
is intentionally not required during extraction. The persistent identity includes both chunker and
embedding-text versions so incompatible generations cannot be mixed.

Indexing is automatically incremental when the active generation has a compatible identity. Exact
unchanged embedding inputs reuse their local vectors; no configuration switch is required. A
provider identity probe still contacts the endpoint on every index operation. `rebuild --force`
disables reuse and performs a full re-embed.

Search uses `defaultResults` when no limit is supplied and rejects limits above `maximumResults`.
`semanticCandidates` and `lexicalCandidates` control the exact-cosine and FTS5 candidate pools used
by hybrid retrieval. Each pool is automatically raised to the requested result limit when
necessary. Equal-weight reciprocal-rank fusion combines the pools; there is no score-weight setting.
Path filters are repository-relative, cannot escape the configured root, and apply to both search
strategies. For indexing, a path filter defines the complete replacement snapshot; it is not a
partial merge, and active files outside the selected scope are removed from the new snapshot.

Superseded generations are retained for safe concurrent searches. They can contain source removed
from the active generation and can make the database grow over time; deleting the database is the
current explicit way to erase all retained local index content.
