# Revision 8 live certification

This checklist certifies one operator-managed embedding endpoint and profile pair. Nomic Embed v1.5
Q8 is the initial fixture, not a product lock-in. Repeat the same procedure with `generic` or
`custom` for another model and record the selected profile with the result.

Do not paste private source, machine-specific repository paths, API keys, vectors, generated index
databases, or complete command output into a public certification record. Record only versions,
profile identity, pass/fail status, counters, and aggregate retrieval metrics.

## 1. Build and configure

From the emCP checkout:

```powershell
npm install
npm run check
npm run build
npm run link:command
```

For a local Nomic v1.5 file, a conservative llama.cpp example is:

```powershell
llama-server `
  -m C:/Models/nomic-embed-text-v1.5.Q8_0.gguf `
  --alias nomic-embed-text-v1.5 `
  --offline `
  --embedding `
  --host 127.0.0.1 `
  --port 8081 `
  --ctx-size 2048 `
  --batch-size 2048 `
  --ubatch-size 2048
```

Use the model's actual trained context. `--ctx-size` cannot extend a model beyond that limit. Batch
and micro-batch size control processing capacity rather than model semantics; tune them for the
machine. emCP can split a rejected multi-input request, but one prepared input must still fit the
endpoint's physical batch and context limits.

Configure the repository being certified:

```powershell
$env:SEMANTIC_MCP_ROOT = 'C:/Projects/example'
$env:SEMANTIC_MCP_DB = 'C:/Projects/example/.semantic-index/index.db'
$env:EMBEDDING_BASE_URL = 'http://127.0.0.1:8081/v1'
$env:EMBEDDING_MODEL = 'nomic-embed-text-v1.5'
$env:EMBEDDING_PROFILE = 'nomic-v1.5'
$env:EMBEDDING_BATCH_SIZE = '8'
$env:EMBEDDING_ADAPTIVE_BATCHING = 'true'
```

For another model, select `generic` when inputs should be unchanged. For a convention not built in,
select `custom` and set `EMBEDDING_DOCUMENT_PREFIX`, `EMBEDDING_QUERY_PREFIX`, and
`EMBEDDING_DIAGNOSTIC_PREFIX`. Never choose a profile merely because its name resembles the model;
use the model's documented input contract.

## 2. Endpoint and identity

```powershell
semantic-code-mcp health --json
semantic-code-mcp embedding-test 'revision eight diagnostic' --json
```

Pass conditions:

- health reports `reachable: true` and finite positive dimensions;
- the profile ID/version is the configured pair;
- the endpoint, model, effective batch size, and adaptive setting are correct;
- output contains no API key, prepared prefix text, input text, vector, or raw endpoint body.

## 3. Fresh, unchanged, and incremental indexing

Start from a dedicated disposable certification database, or remove an old one only when its loss is
intentional. Then run:

```powershell
semantic-code-mcp index --json
semantic-code-mcp status --json
semantic-code-mcp index --json
```

The first build must activate a schema-version-2 generation with the selected profile identity. The
second build must retain the generation ID, report `generationChanged: false`, report zero embedded
chunks, and perform only the diagnostic endpoint request.

In a disposable fixture, add one file, edit one, delete one, and rename one; run `index --json`
again. Verify that counts reflect those operations, unchanged chunks are reused, changed/added and
renamed chunks are embedded, sequences remain dense, and activation is atomic. Do not publish the
changed path list or database.

Change `EMBEDDING_PROFILE` to a different valid profile. A normal `index` and `search` must reject
the incompatible identity. Restore the intended profile, or intentionally run:

```powershell
semantic-code-mcp rebuild --force --json
```

The forced build must embed every selected chunk and activate the new profile identity.

## 4. Search and evaluation

Run conceptual, exact-term, and mixed queries:

```powershell
semantic-code-mcp search 'where is authentication enforced?' --limit 5 --json
semantic-code-mcp search 'ExactIdentifierName' --limit 5 --json
semantic-code-mcp search 'ExactIdentifierName failure recovery' --limit 5 --json
```

Confirm that every result belongs to the active generation, contains a repository-relative path and
line span, and omits vectors and embedding text. Inspect complete files before judging correctness.

The checked-in public relevance fixture provides model-neutral aggregate metrics:

```powershell
$env:RUN_LIVE_EMBEDDING_TEST = '1'
npm run test:live
```

Record the printed Hit@K, precision, recall, MRR, MAP, and nDCG values under the profile ID. These
metrics describe this model/profile pair; they are not a universal threshold or a claim that Nomic
is superior.

## 5. Capacity, failure, and cancellation

Temporarily set a larger `EMBEDDING_BATCH_SIZE` than the endpoint accepts, using only the public
fixture. A recognized multi-input capacity failure should report a positive adaptive split count and
successful smaller batch sizes while preserving result order. Disable adaptation and confirm the
same failure becomes terminal. Restore the normal value afterward.

Test a single input beyond the endpoint context only with generated public text. It must return one
`input-too-large` failure rather than loop or skip the item. Authentication failures must neither
split nor retry. Responses and stderr may include safe status/token counts, but must not contain the
input, API key, authorization header, raw vector, or raw response body.

Cancel an Inspector index request during embedding. The request must stop and the previously active
generation must remain searchable; partial rows in the failed generation must be cleared.

## 6. MCP Inspector

```powershell
npx @modelcontextprotocol/inspector semantic-code-mcp.cmd serve
```

On macOS, Linux, or WSL, omit `.cmd`. Connect and verify the unchanged tool names:

- `semantic_health`
- `semantic_index_preview`
- `semantic_embedding_test`
- `semantic_chunk_preview`
- `semantic_index_status`
- `semantic_index`
- `semantic_search`

Call every tool. Preview, chunk preview, and status must produce no endpoint request. Index and
search must show the configured profile. Protocol stdout must contain only MCP frames; operational
messages belong on stderr.

## 7. OpenCode and restart

Use the configuration in [OpenCode setup](opencode-setup.md), including `EMBEDDING_PROFILE`. Confirm
tool discovery, call health/status/index/search, and verify useful conceptual plus exact-term
results. Stop OpenCode, emCP, and llama.cpp; restart all three without deleting the database. Status
must recover the active generation without endpoint traffic, and search must work with the same
profile identity.

For WSL, use Linux paths and the WSL-linked executable. If the embedding process runs on Windows,
use the reachable Windows host address rather than assuming `127.0.0.1` forwarding. The acceptance
conditions are otherwise identical.

## Certification record

Record:

- date, OS, Node, emCP, llama.cpp, and model-file versions;
- endpoint kind and profile ID/version (never the API key or full machine path);
- offline suite/build/export result;
- fresh/no-op/incremental/force counters;
- aggregate live retrieval metrics by profile;
- MCP Inspector and OpenCode pass/fail;
- restart durability, cancellation, and sanitized-failure pass/fail;
- any model-specific limitation discovered.
