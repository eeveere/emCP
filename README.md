![emCP Banner](https://github.com/eeveere/images/blob/21ad7d9da6d71bfa43431dfdfb022cac9b72d13b/emCP-banner.jpg)
[![CI](https://github.com/eeveere/emCP/actions/workflows/main.yml/badge.svg)](https://github.com/eeveere/emCP/actions/workflows/main.yml)

# emCP

**Local semantic and keyword search over a folder, for AI agents and for you.**

emCP indexes a folder (source code, documentation, transcripts, notes) into a local SQLite file
and searches it by meaning and by exact words at the same time. You use it from the command line
(`semantic-code-mcp`) or give it to an AI agent as Model Context Protocol (MCP) tools. Embeddings
come from an OpenAI-compatible endpoint that you run, such as `llama-server`. Nothing is sent
anywhere else, and there is no telemetry.

The package and command are called `semantic-code-mcp`; the project is called emCP.

---

## How it works

```mermaid
flowchart LR
    A[Folder] --> B[Scan safely]
    B --> C[Line-aware chunks]
    C --> D[Embedding server]
    C --> E[(SQLite: chunks, vectors, FTS5)]
    D --> E
    Q[Query] --> D
    Q --> F[Keyword search FTS5]
    E --> F
    E --> G[Cosine search]
    D --> G
    F --> H[Rank fusion]
    G --> H
    H --> I[CLI / MCP results]
```

1. **Scan.** emCP walks the folder, applies include/exclude rules and `.gitignore`, and always
   skips secrets, credentials, dependency and build folders, and its own index.
2. **Chunk.** Each file is split into overlapping chunks on line boundaries, so every result
   points at exact line numbers.
3. **Embed.** New or changed chunks are sent to your embedding server. Unchanged chunks keep their
   stored vectors, so re-indexing is incremental.
4. **Store.** Chunks, Float32 vectors and a full-text (FTS5) index go into one SQLite file. A
   build writes a new _generation_ and switches to it only when it is complete, so a failed build
   never breaks the index you are searching.
5. **Search.** The query is embedded and compared with every stored vector (exact cosine), and
   the same query runs as a keyword search. The two ranked lists are merged with reciprocal-rank
   fusion.
6. **Return.** Results carry path, line span, the chunk text, and both scores, so you or the agent
   can open the exact source.

More detail: [`docs/architecture.md`](docs/architecture.md).

---

## Quick start

### Requirements

- Node.js 22.13 or later (CI runs Node 24)
- An OpenAI-compatible `/v1/embeddings` endpoint. The examples use
  [llama.cpp](https://github.com/ggml-org/llama.cpp)'s `llama-server`.

### 1. Install the command

`dist/` is committed, so a clone runs without a build step.

```powershell
git clone https://github.com/eeveere/emCP.git
cd emCP
npm install
npm link
semantic-code-mcp --help
```

`npm link` puts `semantic-code-mcp` on your PATH (on Windows it is `semantic-code-mcp.cmd`), so MCP
clients can start it from any folder.

### 2. Start an embedding server

Run it in its own terminal and leave it running:

```powershell
llama-server -m C:\Models\embeddings\nomic-embed-text-v1.5.Q8_0.gguf --embedding --host 127.0.0.1 --port 8081 -c 2048 -b 2048 -ub 2048 -np 1
```

> **Set `-b` and `-ub` at least as large as your longest chunk.** Embedding models read the
> whole input in one batch. With a smaller physical batch (`-ub`), llama-server rejects longer
> chunks, and a single rejected chunk fails the whole index build. emCP's default chunks are up
> to 900 _estimated_ tokens (words and symbols), which can be more in the model's own tokens. Add
> `--device` to pick a GPU.

See [Choosing an embedding model](#choosing-an-embedding-model) for other models.

### 3. Point emCP at a folder

PowerShell:

```powershell
$env:SEMANTIC_MCP_ROOT  = 'C:/Projects/example'
$env:EMBEDDING_BASE_URL = 'http://127.0.0.1:8081/v1'
$env:EMBEDDING_MODEL    = 'nomic-embed-text-v1.5'
$env:EMBEDDING_PROFILE  = 'nomic-v1.5'
```

bash:

```bash
export SEMANTIC_MCP_ROOT=/home/me/projects/example
export EMBEDDING_BASE_URL=http://127.0.0.1:8081/v1
export EMBEDDING_MODEL=nomic-embed-text-v1.5
export EMBEDDING_PROFILE=nomic-v1.5
```

`EMBEDDING_MODEL` is the name emCP sends and records with the index. `EMBEDDING_PROFILE` tells emCP
which prefixes the model expects (see [profiles](#profiles)). The index goes to
`<root>/.semantic-index/index.db` unless you set `SEMANTIC_MCP_DB`.

### 4. Check, index, search

```powershell
semantic-code-mcp health     # endpoint reachable, vector size, index state
semantic-code-mcp preview    # which files would be indexed; sends nothing to the endpoint
semantic-code-mcp index      # build or incrementally update the index
semantic-code-mcp search "where are errors sanitized before reaching the client?" --limit 5
```

Run `index` again after files change; only new or changed chunks are embedded.

Treat results as candidates: open the full file before drawing conclusions. For exhaustive
exact-string matches, use `grep` or your editor's search.

---

## Choosing an embedding model

emCP works with any model your endpoint serves. These three were run through emCP end to end with
llama.cpp (Q8_0 GGUF files):

| Model                                                                               | Dimensions | emCP settings                                    |
| ----------------------------------------------------------------------------------- | ---------- | ------------------------------------------------ |
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF) | 768        | `EMBEDDING_PROFILE=nomic-v1.5`                   |
| [voyage-4-nano](https://huggingface.co/MongoDB/voyage-4-nano-GGUF)                  | 2048       | `custom` profile, prefixes below                 |
| [EmbeddingGemma-300m](https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF)     | 768        | `custom` profile, prefixes below (differ by use) |

Server commands as tested (add `--device` for your GPU):

```powershell
# voyage-4-nano: needs llama.cpp b11729 or later
llama-server -m C:\Models\embeddings\voyage-4-nano-Q8_0.gguf --embedding --host 127.0.0.1 --port 8081 -c 2048 -b 2048 -ub 2048 -np 1

# EmbeddingGemma-300m
llama-server -m C:\Models\embeddings\embeddinggemma-300M-Q8_0.gguf --embedding --host 127.0.0.1 --port 8081 -c 2048 -b 2048 -ub 2048 -np 1
```

Profile settings for the `custom` models:

```powershell
# voyage-4-nano
$env:EMBEDDING_PROFILE           = 'custom'
$env:EMBEDDING_DOCUMENT_PREFIX   = 'Represent the document for retrieval: '
$env:EMBEDDING_QUERY_PREFIX      = 'Represent the query for retrieving supporting documents: '
$env:EMBEDDING_DIAGNOSTIC_PREFIX = 'Represent the query for retrieving supporting documents: '

# EmbeddingGemma-300m (for code, use 'task: code retrieval | query: ' as the query
# and diagnostic prefix instead)
$env:EMBEDDING_PROFILE           = 'custom'
$env:EMBEDDING_DOCUMENT_PREFIX   = 'title: none | text: '
$env:EMBEDDING_QUERY_PREFIX      = 'task: search result | query: '
$env:EMBEDDING_DIAGNOSTIC_PREFIX = 'task: search result | query: '
```

### Measured results

Mean reciprocal rank of the first relevant chunk in the top 10 (MRR@10; 1.0 means it is always
first). "emCP search" is the ranking emCP uses today (semantic + keyword fusion); "semantic only"
is the cosine ranking alone, shown for comparison.

| Model                 | Prose: emCP search | Prose: semantic only | Code: emCP search | Code: semantic only |
| --------------------- | ------------------ | -------------------- | ----------------- | ------------------- |
| nomic-embed-text-v1.5 | 0.751              | 0.724                | 0.369             | 0.345               |
| voyage-4-nano         | **0.814**          | 0.792                | **0.522**         | **0.739**           |
| EmbeddingGemma-300m   | 0.783              | 0.790                | 0.516             | 0.717               |

How these were measured, and what they do not show:

- **Prose:** 39 questions over one English oral-history interview transcript (15 files, 123
  chunks). **Code:** 40 questions over this repository (327 chunks).
- One machine, llama.cpp on Vulkan, Q8_0 weights, each model at its full dimension.
- The question sets are small, and they were written by people who knew where the answers were,
  so differences of a few hundredths are within noise. Treat the table as a guide, not a ranking.
- For code, keyword fusion lowers the score of the stronger models: long natural-language
  questions match nearly every chunk by keyword, and fusion then pushes good semantic matches
  down. See [Known limits](#known-limits).
- Qwen3-Embedding-0.6B and jina-code-embeddings-0.5b were also tested. Both scored below
  voyage-4-nano and EmbeddingGemma on prose; on code, their semantic-only scores (0.633 and 0.639)
  were below those two models but well above nomic.

Changing the model, its dimensions, or the profile makes the old index incompatible. emCP refuses
to search it until you run `semantic-code-mcp rebuild --force`.

---

## Using it from an MCP client

`semantic-code-mcp serve` runs an MCP server over stdio. Example for
[OpenCode](https://opencode.ai) on Windows (on Linux, macOS or WSL use `"semantic-code-mcp"`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "semantic-search": {
      "type": "local",
      "command": ["semantic-code-mcp.cmd", "serve"],
      "environment": {
        "SEMANTIC_MCP_ROOT": "C:/Projects/example",
        "EMBEDDING_BASE_URL": "http://127.0.0.1:8081/v1",
        "EMBEDDING_MODEL": "nomic-embed-text-v1.5",
        "EMBEDDING_PROFILE": "nomic-v1.5"
      },
      "enabled": true,
      "timeout": 120000
    }
  }
}
```

Tools the server provides:

| Tool                      | What it does                                                                   |
| ------------------------- | ------------------------------------------------------------------------------ |
| `semantic_search`         | Search the index; optional `limit` and `paths` filters                         |
| `semantic_index`          | Build or incrementally update the index; `force: true` re-embeds everything    |
| `semantic_index_status`   | Show the active index and its identity, without contacting the endpoint        |
| `semantic_health`         | Check configuration, endpoint reachability and index state                     |
| `semantic_index_preview`  | List the files that would be indexed, without sending anything to the endpoint |
| `semantic_chunk_preview`  | Show how files would be chunked (metadata only), without embedding             |
| `semantic_embedding_test` | Send one short test input to the endpoint and report the vector size           |

To inspect the server by hand:

```powershell
npx @modelcontextprotocol/inspector semantic-code-mcp.cmd serve
```

A model does not always pick a tool just because it exists. A line in your agent's project
instructions helps, for example: _"Use `semantic_search` to find code or text by meaning; use grep
for exact strings; read the full file before editing."_ More setup notes, including WSL:
[`docs/opencode-setup.md`](docs/opencode-setup.md).

---

## Configuration

Environment variables (full list in [`docs/configuration.md`](docs/configuration.md)):

| Variable               | Default                    | Meaning                                          |
| ---------------------- | -------------------------- | ------------------------------------------------ |
| `SEMANTIC_MCP_ROOT`    | current directory          | Folder to index                                  |
| `SEMANTIC_MCP_DB`      | `.semantic-index/index.db` | Index file, relative to the root unless absolute |
| `EMBEDDING_BASE_URL`   | `http://127.0.0.1:8081/v1` | OpenAI-compatible API base                       |
| `EMBEDDING_MODEL`      | `embedding-model`          | Model name sent to the endpoint                  |
| `EMBEDDING_API_KEY`    | unset                      | Optional bearer token; never logged or stored    |
| `EMBEDDING_PROFILE`    | `generic`                  | `generic`, `nomic-v1.5`, or `custom`             |
| `EMBEDDING_BATCH_SIZE` | `8`                        | Chunks per embedding request                     |

### Profiles

A profile decides what text is actually sent to the model:

- `generic` sends text unchanged. Use it for models that expect no prefixes.
- `nomic-v1.5` adds `search_document: ` to chunks and `search_query: ` to queries.
- `custom` uses your own `EMBEDDING_DOCUMENT_PREFIX`, `EMBEDDING_QUERY_PREFIX` and
  `EMBEDDING_DIAGNOSTIC_PREFIX`. All three must be set; an empty string is allowed.

emCP never guesses a profile from the model name. The profile is stored with the index, so vectors
made with different prefixes are never mixed.

### Per-folder settings

An optional `semantic-code.json` in the indexed folder controls what is indexed, chunk sizes and
result counts. Example for a folder of transcripts, with smaller chunks:

```json
{
  "include": ["**/*.txt"],
  "chunking": { "targetTokens": 120, "maximumTokens": 180, "overlapTokens": 30 },
  "search": {
    "semanticCandidates": 30,
    "lexicalCandidates": 30,
    "defaultResults": 5,
    "maximumResults": 10
  }
}
```

Without it, emCP indexes `src/**/*`, `docs/**/*` and `*.md`, with chunks of about 600 estimated
tokens (maximum 900, overlap 100). Security exclusions always apply, even with your own `exclude` list.

---

## CLI reference

```text
semantic-code-mcp health [--json]
semantic-code-mcp preview [--path <path>] [--json]
semantic-code-mcp extract [--path <path>] [--json]
semantic-code-mcp index [--path <path>] [--json]
semantic-code-mcp status [--json]
semantic-code-mcp search <query> [--limit <n>] [--path <path>] [--json]
semantic-code-mcp rebuild --force [--path <path>] [--json]
semantic-code-mcp embedding-test [text] [--json]
semantic-code-mcp serve
semantic-code-mcp --help
```

`--path` on `index` and `rebuild` means "this is the whole index now": files outside the given
paths are dropped from the new generation, not kept.

---

## Known limits

- **Old generations are never deleted.** Each build that changes something adds a generation, and
  previous ones stay in the database. Search only reads the active one, but the file grows, and
  text you removed or corrected is still inside it. Deleting the database file (then running
  `index`) is currently the way to erase it.
- **Search compares the query with every stored vector.** That is exact but scales linearly:
  about 50 ms per search at 327 chunks with a local GPU endpoint, and about 1 s at 20,000 chunks
  of 2048 dimensions (one Windows desktop). There is no approximate index yet.
- **One chunk the endpoint rejects fails the whole build.** The previous index stays active. Raise
  the server's `-b`/`-ub`, or lower `maximumTokens` in `semantic-code.json`.
- **Keyword fusion can hurt long questions.** The keyword search ORs every word of the query, so a
  long natural-language question matches most chunks, and fusion can push the best semantic
  matches down (see the code column above). Short keyword or identifier queries benefit from it.
- **Token counts are estimates.** Chunk sizes use a word-and-symbol count, not the model's
  tokenizer, so a chunk can be longer in model tokens than its estimate.
- **Changing model, dimensions or profile needs `rebuild --force`**, which re-embeds everything.

---

## Safety and privacy

- Only the configured embedding endpoint receives file content. There is no cloud fallback and no
  telemetry.
- Paths given to search or index cannot escape the configured root; symlinks pointing outside it
  are skipped.
- `.env` files, credentials, secrets, private keys, `.git`, dependency and build folders, and the
  index itself are always excluded.
- `EMBEDDING_API_KEY` is used for requests only; it never appears in the index, reports or logs.
  Endpoint URLs containing a username or password are refused.
- The MCP server writes only protocol messages to stdout; diagnostics go to stderr.

---

## Development

```powershell
npm install
npm run check        # type-check, lint, format check, tests
npm run build        # rebuild dist/ after changing src/
npm run test:live    # optional: runs against a real embedding endpoint
```

`dist/` is committed so emCP runs straight from a clone. Rebuild and commit it with any change to
`src/`; CI fails if the committed `dist/` differs from a fresh build. Details:
[`docs/development.md`](docs/development.md).

## Documentation

- [`docs/architecture.md`](docs/architecture.md): design and implementation notes by revision
- [`docs/configuration.md`](docs/configuration.md): every setting
- [`docs/decisions.md`](docs/decisions.md): design decisions and their reasons
- [`docs/compatibility.md`](docs/compatibility.md): API and behaviour changes between versions
- [`docs/development.md`](docs/development.md): development and testing
- [`docs/opencode-setup.md`](docs/opencode-setup.md): OpenCode on Windows and WSL

## License

MIT
