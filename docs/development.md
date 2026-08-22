# Development

Prerequisites: Node.js 22.13 or later and npm. Revisions 4 through 8 use the built-in `node:sqlite`
module.

```powershell
npm install
npm run check
npm run build
npm run link:command
semantic-code-mcp --help
```

Normal tests use a deterministic in-process fake OpenAI-compatible endpoint. They never contact
the configured local server. Indexing tests cover SQLite restart persistence, FTS5 synchronization,
portable vector encoding, identity replacement, exact incremental reuse, no-op builds, deterministic
resequencing, builder exclusion, cancellation, and rollback to the previous active generation.
Retrieval tests cover cosine order, FTS5 term ranking, reciprocal-rank fusion, stable ties, identity
enforcement, generation isolation, safe path filtering and query construction, offline relevance
metrics, local missing-index failures, CLI output, and MCP stdio behavior. To opt into the live
endpoint test:

```powershell
$env:RUN_LIVE_EMBEDDING_TEST='1'
$env:EMBEDDING_MODEL='your-model-id'
$env:EMBEDDING_PROFILE='generic' # or nomic-v1.5/custom
npm run test:live
```

The live suite uses the selected profile for its diagnostic probe, then builds and searches a small
checked-in public fixture. It prints Hit@K/precision/recall/MRR/MAP/nDCG metrics labelled by profile
without asserting that one model family is universally superior. For `custom`, set all three prefix
variables documented in [configuration](configuration.md). The normal suite never contacts a live
endpoint.

The endpoint is contacted only by commands/tests that explicitly invoke health, embedding, index
building, or search. An unchanged incremental build still identifies the endpoint, but sends no
repository chunk inputs. `preview`, `extract`, `status`, `semantic_index_preview`,
`semantic_chunk_preview`, and `semantic_index_status` remain local-only.
