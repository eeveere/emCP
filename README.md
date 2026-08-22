![emCP Banner](https://github.com/eeveere/images/blob/21ad7d9da6d71bfa43431dfdfb022cac9b72d13b/emCP-banner.jpg)

# semantic-code-mcp

A local-first TypeScript service for semantic code search. It is being built as a reusable core
library, a CLI, and an MCP stdio adapter for OpenCode and other compatible clients.

Revisions 0 through 8 provide validated configuration, an OpenAI-compatible embedding client,
health diagnostics, safe repository discovery, deterministic line-aware extraction, atomic SQLite
index generations, exact semantic retrieval, incremental vector reuse, hybrid lexical/semantic
ranking, offline relevance evaluation, purpose-aware model-neutral embedding profiles, adaptive
batch compatibility, CLI commands, and MCP tools.

## Prerequisites and installation

- Node.js 22.13 or later
- An OpenAI-compatible embedding endpoint (llama.cpp is supported)

```powershell
npm install
npm run check
npm run build
npm run link:command
semantic-code-mcp --help
```

Dependencies are pinned for repeatable builds. The MCP adapter uses the official split v2 SDK
package introduced for current MCP releases. Persistence uses Node's built-in SQLite and FTS5; no
native package or loadable vector extension is required or enabled.

## llama.cpp embedding server

Exact flags can vary by llama.cpp release; inspect `llama-server --help`. A typical dedicated
embedding process resembles:

```text
llama-server -m C:/Models/embedding-model.gguf --embedding --host 127.0.0.1 --port 8081
```

Test the endpoint without exposing source files:

```powershell
$body = @{ model = 'replace-with-model-id'; input = @('connectivity test') } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8081/v1/embeddings -ContentType application/json -Body $body
```

Set `EMBEDDING_API_KEY` only when the endpoint requires it. The authorization header is omitted
otherwise. No cloud fallback or telemetry exists.

Set `EMBEDDING_PROFILE=nomic-v1.5` for Nomic Embed v1.5 task prefixes. Keep the default `generic`
for models that expect unchanged input, or use `custom` with explicit document, query, and
diagnostic prefixes. The model ID never selects behavior implicitly.

## Configuration

Copy `.env.example` values into the process environment (the application does not silently load
`.env` files). See [configuration](docs/configuration.md) for every variable. Optional repository
settings live in `semantic-code.json`:

```json
{
  "include": ["src/**/*", "docs/**/*", "*.md"],
  "exclude": [".git/**", ".semantic-index/**", "node_modules/**", "dist/**", "**/.env*"],
  "chunking": { "targetTokens": 600, "maximumTokens": 900, "overlapTokens": 100 },
  "search": {
    "semanticCandidates": 30,
    "lexicalCandidates": 30,
    "defaultResults": 8,
    "maximumResults": 20
  }
}
```

## CLI and MCP

`npm run link:command` installs the project's `semantic-code-mcp` executable on the current
user's PATH. This is the recommended MCP launch contract because it does not depend on the
client's working directory.

```powershell
semantic-code-mcp health
semantic-code-mcp health --json
semantic-code-mcp preview
semantic-code-mcp preview --path src --json
semantic-code-mcp extract
semantic-code-mcp extract --path src --json
semantic-code-mcp index
semantic-code-mcp status --json
semantic-code-mcp search "where are errors sanitized?" --limit 5
semantic-code-mcp rebuild --force
semantic-code-mcp embedding-test "hello"
semantic-code-mcp serve
```

Test the built stdio server with the official Inspector:

```powershell
npx @modelcontextprotocol/inspector semantic-code-mcp.cmd serve
```

On macOS, Linux, and WSL, use `semantic-code-mcp` instead of the Windows `.cmd` name. The linked
command resolves the build independently of the directory from which Inspector was opened.

Then connect and list tools. `semantic_index_preview`, `semantic_chunk_preview`, and
`semantic_index_status` make no embedding requests. `semantic_index` incrementally synchronizes a
durable generation and sends only new or changed embedding text to the configured endpoint.
`semantic_search` sends the query to that same endpoint and fuses semantic candidates with local
FTS5 exact-term candidates from the same active generation. Chunk previews omit repository content
from their response. Server logs go only to stderr. See
[OpenCode setup](docs/opencode-setup.md) for Windows and WSL examples.

## Revision 3 core contracts

New orchestration boundaries return `Result<T, Error>` or `AsyncResult<T>` instead of relying on
rejected promises for expected failures. Failure Results retain the original `Error` for local
control flow and define safe JSON serialization using a small whitelist; sensitive detail keys are
redacted and circular values cannot break serialization.

The exported workflow engine validates duplicate tasks, missing dependencies, cycles, duplicate
output declarations, and undeclared runtime outputs before or during execution. Independent tasks
run concurrently. A `KeyedLock` serializes only tasks that resolve to the same key. Task hooks are
awaited in task-then-global order, while observational subscribers are dispatched without blocking
execution and cannot fail a workflow. The workflow context contains values and cancellation only;
task outputs come from the task's returned Result.

The `line-aware-v1` extractor normalizes line endings, keeps normal chunks on complete line
boundaries, splits a single oversized line at token boundaries, and applies overlap without
exceeding `maximumTokens`. Token counts use a deterministic local estimator rather than a
model-specific tokenizer. Extraction never contacts the embedding endpoint. JSON CLI and MCP
previews expose chunk metadata only; repository content remains available solely through the local
library report for later indexing stages.

See [compatibility](docs/compatibility.md) for the Revision 3 aliases removed on schedule.

## Revision 4 durable indexing

The index database uses schema-versioned SQLite tables for generations, files, chunks, and FTS5.
Vectors are stored as deterministic little-endian Float32 blobs. A generation becomes active only
after every embedding batch is validated and persisted; cancellation or failure leaves the previous
active generation untouched and removes partial chunk data.

Index identity binds the canonical repository root, provider, endpoint, model, measured dimensions,
chunker version, embedding-text version, and vector format. `index` refuses to replace an
incompatible active identity. Use `rebuild --force` only when the model or another identity field was
intentionally changed. `status` and `semantic_index_status` read SQLite without contacting the
embedding endpoint.

## Revision 5 semantic retrieval

Semantic search embeds the query with the active generation's provider identity and performs an
exact cosine scan through a replaceable vector-search interface. Provider, endpoint, model, and
dimensions must match the active generation; changing any of them requires `rebuild --force` before
searching. If a rebuild is in progress, searches continue using the previous active generation.

Results are ordered by descending score with stored chunk sequence as a deterministic tie-breaker.
They include repository-relative paths, line spans, language, token estimate, score, and chunk
content, but never the stored embedding text or vector. `--path` and MCP `paths` filters accept only
safe repository-relative paths. Limits default to `search.defaultResults` and cannot exceed
`search.maximumResults`.

## Revision 6 incremental indexing

Run `index` or `semantic_index` again after repository changes. With a compatible active identity,
the service compares exact current chunks locally, reuses unchanged vectors, embeds only new or
changed inputs, and atomically activates a complete replacement generation. Renames re-embed because
the repository path is part of the embedding input. A fully unchanged snapshot keeps the current
generation instead of creating another one; the provider identity probe still contacts the endpoint.

`rebuild --force` and MCP `force: true` always perform a full re-embed and permit an intentional
identity replacement. `--path` and MCP `paths` keep their replacement-snapshot behavior: a filtered
index contains only the selected scope and does not merge with out-of-scope files from the previous
generation.

Superseded generations are retained so searches already in progress can finish safely. This means
deleted source can remain in the local database and repeated changed builds can increase its size.
Delete the dedicated index database when complete local erasure is required, then rebuild it.

## Revision 7 hybrid retrieval and evaluation

Search now combines exact cosine candidates with generation-scoped SQLite FTS5 candidates. The two
ranked lists are joined with equal-weight reciprocal-rank fusion using a fixed constant of 60;
persisted chunk sequence resolves final ties. The public result `score` is the normalized fused score
from 0 to 1, not raw cosine similarity. Optional `semanticScore`, `lexicalScore`, `semanticRank`, and
`lexicalRank` fields expose each result's supporting evidence without exposing vectors or embedding
text.

`semanticCandidates` and `lexicalCandidates` control their respective candidate pools and are each
raised to at least the requested result limit. Lexical terms are quoted safely and path filters apply
to both retrievers. Search still validates and embeds through the configured provider; lexical
matching does not hide an unavailable or incompatible embedding endpoint.

Library consumers can use `evaluateRetrievalRankings` for deterministic offline binary-relevance
evaluation. It reports Hit@K, mean Precision@K, mean Recall@K, MRR, MAP@K, and mean nDCG@K without
contacting the embedding endpoint or opening the index.

## Model changes and troubleshooting

Persistent generations bind model identifier and measured dimensions into their identity. After
changing embedding models, run `rebuild --force`. Incompatible vectors are retained only in
superseded generations and are never mixed with the active generation.

- Unreachable: confirm the dedicated server is listening on 8081 and the host is reachable from
  the Windows/WSL environment that launches OpenCode.
- 404/501: confirm the base URL ends at `/v1`, so the client calls `/v1/embeddings`, and start
  llama.cpp with embeddings enabled.
- Incorrect model: use the identifier accepted by that server; it is deployment-specific.
- Profile mismatch: select the correct explicit profile, then run `rebuild --force`; search never
  mixes vectors produced by different input transformations.
- Physical batch errors: adaptive batching is enabled by default and splits recognized capacity
  failures. Set `EMBEDDING_MAX_BATCH_INPUTS` when the endpoint has a known input-count limit.
- Per-input context errors: lower chunking limits and rebuild, or declare
  `EMBEDDING_MAX_INPUT_TOKENS` for local preflight. Splitting a batch cannot make one oversized input
  fit the model context.
- Dimension errors: do not reuse an index built with another model/configuration.
- MCP connection corruption: never write logs to stdout; this project writes its banner to stderr.
- Tool not selected: use the project instructions in the OpenCode guide.
- SQLite extension failure: extension loading is disabled and no extension is required.

## Revision 8 adaptable embeddings

Every embedding operation declares whether its input is a repository document, a user query, or a
diagnostic probe. A replaceable profile prepares that text before the unchanged OpenAI-compatible
transport sends it. The built-in `generic`, `nomic-v1.5`, and `custom` profiles all implement the
same public contract; adding another model convention does not require changes to indexing,
retrieval, CLI, MCP, or SQLite.

The selected profile's ID, version, and transformation fingerprint are persisted in schema version 2. Existing schema version 1 databases migrate transactionally to `generic@1` without modifying
stored vectors. Incremental reuse and search require an exact profile identity match.

Recognized multi-input capacity failures are split into deterministic halves. Transient retries,
authentication failures, malformed responses, and terminal single-input context overflow remain
separate typed outcomes. Health, index, and search reports expose only bounded batch counters and
profile identity—not prepared input, custom prefix text, credentials, raw endpoint bodies, or
vectors. See [configuration](docs/configuration.md) and the
[Revision 8 certification checklist](docs/revision-8-certification.md).

## Development status

See [architecture and revision checklist](docs/architecture.md), [decisions](docs/decisions.md), and
[development](docs/development.md). The main generative endpoint (commonly port 8080) remains
outside this project and separate from the embedding endpoint.
# emCP
