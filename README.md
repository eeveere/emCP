![emCP Banner](https://github.com/eeveere/images/blob/21ad7d9da6d71bfa43431dfdfb022cac9b72d13b/emCP-banner.jpg)
[![CI](https://github.com/eeveere/emCP/actions/workflows/main.yml/badge.svg)](https://github.com/eeveere/emCP/actions/workflows/main.yml)

# emCP

**Local-first semantic code retrieval for AI agents and developer tools.**

emCP is a lightweight, model-agnostic semantic indexing and retrieval service for source repositories. It combines embedding-based search with lexical search, persists indexes locally in SQLite, and exposes the result through both a CLI and Model Context Protocol (MCP) tools.

It is designed to give coding agents and developer tools a durable way to answer questions like:

- _Where is authentication handled?_
- _What code controls retry behavior?_
- _Where are errors sanitized before reaching the client?_
- _Which parts of the repository implement workspace resolution?_

without requiring the model to repeatedly scan an entire repository or depend on a hosted vector database.

> **Local by default. Model agnostic. Built for agents.**

---

## Why emCP?

AI coding tools are good at reasoning about code they can see.

The harder problem is deciding **what code should enter the context in the first place**.

Large repositories quickly exceed the useful context window of a model, and exact-string search only works when the model already knows the terminology used by the codebase. Pure vector search has the opposite weakness: it can find conceptually related code while missing strong lexical signals such as identifiers, filenames, and exact technical terms.

emCP treats repository retrieval as its own systems problem.

It builds a persistent local representation of a codebase and combines:

- **semantic similarity** for conceptual retrieval
- **FTS5 lexical search** for exact-term evidence
- **incremental indexing** to avoid recomputing unchanged embeddings
- **atomic index generations** so failed rebuilds never corrupt the searchable index
- **explicit embedding profiles** so model-specific input conventions remain predictable
- **MCP tools** so coding agents can query the index directly

The generative model and embedding model remain independent. emCP does not require a particular LLM, coding agent, vector database, or embedding provider.

---

## Architecture

```mermaid
flowchart LR
    A[Source Repository] --> B[Safe Repository Discovery]
    B --> C[Line-Aware Chunk Extraction]

    C --> D[Incremental Index Planner]
    D --> E[Embedding Client]
    E --> F[OpenAI-Compatible<br/>Embedding Endpoint]

    D --> G[(SQLite)]

    G --> H[Stored Chunks]
    G --> I[Float32 Vectors]
    G --> J[FTS5 Lexical Index]
    G --> K[Index Generations]

    L[Search Query] --> M[Embedding Profile]
    M --> E

    L --> N[FTS5 Retrieval]
    L --> O[Semantic Retrieval]

    J --> N
    I --> O

    N --> P[Reciprocal Rank Fusion]
    O --> P

    P --> Q[Ranked Code Chunks]

    Q --> R[CLI]
    Q --> S[MCP Tools]
    S --> T[AI Coding Agent]
```

At a high level:

1. emCP safely discovers repository files.
2. Source is split into deterministic, line-aware chunks.
3. New or changed chunks are sent to an OpenAI-compatible embedding endpoint.
4. Unchanged vectors are reused from the existing generation.
5. Chunks, metadata, vectors, and lexical terms are persisted in SQLite.
6. Search runs semantic and lexical retrieval against the same active generation.
7. Ranked results are fused using reciprocal-rank fusion.
8. Results are exposed through the CLI or MCP.

See [`docs/architecture.md`](docs/architecture.md) for the deeper implementation architecture.

---

## Key capabilities

### Hybrid code retrieval

Semantic similarity and SQLite FTS5 lexical retrieval run independently and are combined using equal-weight reciprocal-rank fusion.

This lets emCP retrieve code by both **meaning** and **exact terminology**.

For example:

```text
semantic-code-mcp search "where are errors sanitized?" --limit 5
```

Search results can include:

- repository-relative path
- line span
- detected language
- token estimate
- fused relevance score
- semantic and lexical evidence
- source chunk content

The public score represents normalized fused ranking, rather than raw cosine similarity.

---

### Incremental indexing

Re-indexing a repository does not automatically mean re-embedding the repository.

When the active index is compatible, emCP compares the current extracted chunks against the existing generation and:

- reuses vectors for unchanged embedding inputs
- embeds only new or changed chunks
- removes files no longer present in the new snapshot
- activates the replacement generation atomically

A completely unchanged repository keeps its existing active generation.

Use a forced rebuild only when intentionally replacing the embedding identity or performing a complete re-embed.

```text
semantic-code-mcp index
semantic-code-mcp rebuild --force
```

---

### Atomic index generations

emCP does not mutate the currently searchable index in place.

Index builds create a replacement generation. That generation becomes active only after all required embedding batches have been validated and persisted successfully.

If indexing fails or is cancelled:

- the previous generation remains active
- partially written chunk data is removed
- searches can continue against the previous valid generation

Superseded generations are retained so searches already in progress can finish against a consistent snapshot.

---

### Model-agnostic embeddings

emCP talks to an **OpenAI-compatible embeddings API** and does not bind retrieval behavior to a specific model name.

Embedding behavior is instead selected explicitly through a profile.

Built-in profiles include:

- `generic`
- `nomic-v1.5`
- `custom`

For example:

```text
EMBEDDING_PROFILE=nomic-v1.5
```

The selected profile controls how document, query, and diagnostic inputs are prepared.

Profile identity and transformation fingerprints are persisted with the index so vectors generated under incompatible input conventions cannot be silently mixed.

emCP never guesses behavior from the model identifier.

---

### Adaptive embedding batches

Embedding endpoints vary significantly in how many inputs they can accept in one request.

emCP can automatically split recognized capacity failures into deterministic smaller batches while preserving output order.

Authentication failures, malformed responses, unknown request failures, and terminal single-input context overflow remain distinct typed outcomes rather than being incorrectly treated as batch-size problems.

---

### Local-first persistence

Indexes are stored in SQLite using:

- schema-versioned tables
- FTS5 lexical indexing
- deterministic little-endian Float32 vector blobs
- persistent index identity
- generation metadata

No external vector database is required.

SQLite extension loading is disabled, and no loadable vector extension is required.

The database stays local to the configured repository.

---

### Failure-safe orchestration

Expected workflow failures are represented explicitly rather than being handled only through rejected promises.

The workflow layer validates conditions including:

- duplicate tasks
- missing dependencies
- dependency cycles
- duplicate output declarations
- undeclared runtime outputs

Independent tasks can execute concurrently, while keyed locking serializes only operations that resolve to the same resource key.

Errors retain useful local information while exposing only bounded, sanitized JSON across external interfaces.

---

### Offline retrieval evaluation

Library consumers can evaluate ranking quality without contacting an embedding endpoint or opening an index.

Available metrics include:

- Hit@K
- Precision@K
- Recall@K
- Mean Reciprocal Rank
- MAP@K
- nDCG@K

This allows changes to retrieval behavior to be tested against deterministic relevance fixtures.

---

## Interfaces

emCP is built as three cooperating surfaces:

### Core library

Reusable indexing, retrieval, orchestration, embedding, and persistence components.

### CLI

The `semantic-code-mcp` command provides repository inspection, indexing, health diagnostics, retrieval, and server lifecycle operations.

### MCP server

A stdio Model Context Protocol adapter exposes indexing and retrieval directly to compatible AI agents and development tools.

---

## Installation

### Requirements

- Node.js 22.13 or later
- an OpenAI-compatible embedding endpoint

Install dependencies and build:

```bash
npm install
npm run check
npm run build
npm run link:command
```

Verify the command:

```bash
semantic-code-mcp --help
```

Dependencies are pinned for repeatable builds.

---

## Quick start

### 1. Start an embedding server

A dedicated `llama.cpp` embedding server can be used locally.

Exact arguments vary between llama.cpp releases, so check:

```bash
llama-server --help
```

A typical process resembles:

```bash
llama-server \
  -m C:/Models/embedding-model.gguf \
  --embedding \
  --host 127.0.0.1 \
  --port 8081
```

Test the endpoint before indexing.

PowerShell:

```powershell
$body = @{
  model = 'replace-with-model-id'
  input = @('connectivity test')
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:8081/v1/embeddings `
  -ContentType application/json `
  -Body $body
```

No cloud fallback or telemetry is used.

---

### 2. Configure emCP

Configuration comes from environment variables and an optional `semantic-code.json` in the repository root.

Example:

```text
SEMANTIC_MCP_ROOT=C:/Projects/example
SEMANTIC_MCP_DB=C:/Projects/example/.semantic-index/index.db

EMBEDDING_BASE_URL=http://127.0.0.1:8081/v1
EMBEDDING_MODEL=replace-with-model-id
EMBEDDING_PROFILE=generic
```

Example `semantic-code.json`:

```json
{
  "include": ["src/**/*", "docs/**/*", "*.md"],
  "exclude": [".git/**", ".semantic-index/**", "node_modules/**", "dist/**", "**/.env*"],
  "chunking": {
    "targetTokens": 600,
    "maximumTokens": 900,
    "overlapTokens": 100
  },
  "search": {
    "semanticCandidates": 30,
    "lexicalCandidates": 30,
    "defaultResults": 8,
    "maximumResults": 20
  }
}
```

See [`docs/configuration.md`](docs/configuration.md) for all configuration options.

---

### 3. Inspect the repository

Before embedding anything:

```bash
semantic-code-mcp health
semantic-code-mcp preview
semantic-code-mcp extract
```

JSON output is also available:

```bash
semantic-code-mcp health --json
semantic-code-mcp preview --json
semantic-code-mcp extract --json
```

Preview interfaces expose chunk metadata without returning repository source content.

---

### 4. Build the index

```bash
semantic-code-mcp index
```

Check its state:

```bash
semantic-code-mcp status --json
```

Future runs of `index` automatically reuse compatible unchanged vectors.

---

### 5. Search

```bash
semantic-code-mcp search \
  "where are errors sanitized?" \
  --limit 5
```

Use semantic search when locating code by:

- behavior
- responsibility
- architectural purpose
- concept
- related terminology
- approximate identifiers

Use conventional grep or repository search when exhaustive exact-string matching is required.

Search results should be treated as candidate locations. Inspect complete source files before drawing conclusions or making edits.

---

## CLI

```text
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

`npm run link:command` installs the executable on the current user's PATH so MCP clients do not need to launch it from the project directory.

---

## MCP

Start the stdio server:

```bash
semantic-code-mcp serve
```

Or inspect the built server with the official MCP Inspector:

### Windows

```bash
npx @modelcontextprotocol/inspector semantic-code-mcp.cmd serve
```

### macOS / Linux / WSL

```bash
npx @modelcontextprotocol/inspector semantic-code-mcp serve
```

Available MCP functionality includes repository preview, chunk inspection, index status, incremental indexing, and semantic retrieval.

The primary retrieval workflow is:

```text
repository
    ↓
semantic_index
    ↓
persistent local generation
    ↓
semantic_search
    ↓
candidate source chunks
    ↓
agent reads complete files
```

Server logs are written only to `stderr` so MCP's `stdout` transport remains clean.

See [`docs/opencode-setup.md`](docs/opencode-setup.md) for OpenCode configuration examples on Windows and WSL.

---

## Index identity

A persistent index is bound to the configuration that produced its vectors.

Identity includes information such as:

- canonical repository root
- embedding provider
- endpoint
- model identifier
- measured vector dimensions
- embedding profile
- profile transformation fingerprint
- chunker version
- embedding-text version
- vector format

Search validates the current embedding environment against the active generation.

Changing an incompatible part of that identity requires:

```bash
semantic-code-mcp rebuild --force
```

Vectors from incompatible generations are never mixed.

---

## Repository safety

emCP is intentionally conservative about repository boundaries.

Path filters:

- remain relative to the configured repository
- cannot escape the repository root
- apply to both lexical and semantic retrieval

Default exclusions protect common sensitive locations and file types including:

- environment files
- credentials
- secrets
- private keys
- dependency directories
- build output
- Git metadata
- emCP's own index data

Embedding endpoint credentials are supplied separately and are never included in index identity or status output.

---

## Design principles

### Local first

Repository data and persistent retrieval state should remain under the operator's control.

### Explicit over magical

Model behavior, index identity, profile selection, and rebuild boundaries are explicit rather than guessed.

### Failure should preserve the last known-good state

A broken embedding request should not destroy a usable repository index.

### Retrieval should use multiple kinds of evidence

Semantic similarity is useful, but exact lexical information still matters in source code.

### Expensive work should be reusable

Unchanged source should not require repeated embeddings.

### Infrastructure should remain replaceable

Embedding providers, vector search implementations, model-specific text preparation, and external adapters are kept behind defined boundaries.

### Agents should receive candidates, not unquestionable truth

Retrieval narrows the search space. The agent still needs to inspect the relevant source before making decisions.

---

## Documentation

More detailed project documentation lives under [`docs/`](docs/):

- [`architecture.md`](docs/architecture.md) — architecture and implementation contracts
- [`configuration.md`](docs/configuration.md) — environment and repository configuration
- [`decisions.md`](docs/decisions.md) — design decisions and rationale
- [`development.md`](docs/development.md) — development and validation workflow
- [`opencode-setup.md`](docs/opencode-setup.md) — OpenCode integration

The README is intentionally an overview. The deeper implementation history, contracts, compatibility boundaries, and certification material live in the project documentation.

---

## Development status

emCP currently includes:

- safe repository discovery
- deterministic line-aware extraction
- OpenAI-compatible embeddings
- persistent SQLite indexes
- atomic generation activation
- exact cosine semantic retrieval
- SQLite FTS5 lexical retrieval
- reciprocal-rank fusion
- incremental vector reuse
- explicit embedding profiles
- adaptive batch handling
- retrieval evaluation
- CLI tooling
- MCP integration
- structured failure handling
- index compatibility validation

The main generative model endpoint remains outside emCP.

This separation is intentional: emCP provides **retrieval infrastructure**, while the agent or model consuming that retrieval remains independently replaceable.

---

## License

MIT
