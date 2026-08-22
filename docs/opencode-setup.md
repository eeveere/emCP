# OpenCode setup

## Windows

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "semantic-code": {
      "type": "local",
      "command": ["semantic-code-mcp.cmd", "serve"],
      "environment": {
        "SEMANTIC_MCP_ROOT": "C:/Projects/example",
        "SEMANTIC_MCP_DB": "C:/Projects/example/.semantic-index/index.db",
        "EMBEDDING_BASE_URL": "http://127.0.0.1:8081/v1",
        "EMBEDDING_MODEL": "replace-with-model-id",
        "EMBEDDING_PROFILE": "generic"
      },
      "enabled": true,
      "timeout": 120000
    }
  }
}
```

## WSL

Build and launch with the WSL Node runtime and Linux paths. If llama.cpp runs in Windows and
`127.0.0.1` forwarding is unavailable, obtain the Windows host address from WSL's default route
and use that address in `EMBEDDING_BASE_URL`. Do not point OpenCode's generative-model URL at the
embedding server; ports 8080 and 8081 have separate responsibilities.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "semantic-code": {
      "type": "local",
      "command": ["semantic-code-mcp", "serve"],
      "environment": {
        "SEMANTIC_MCP_ROOT": "/home/me/projects/example",
        "SEMANTIC_MCP_DB": "/home/me/projects/example/.semantic-index/index.db",
        "EMBEDDING_BASE_URL": "http://127.0.0.1:8081/v1",
        "EMBEDDING_MODEL": "replace-with-model-id",
        "EMBEDDING_PROFILE": "generic"
      },
      "enabled": true,
      "timeout": 120000
    }
  }
}
```

Build the durable local index with `semantic_index`, inspect it with `semantic_index_status`, and
query it with hybrid `semantic_search`. It combines embedding similarity with exact-term FTS5
evidence from the same active generation. Run `semantic_index` again after source changes; compatible exact
chunks reuse local vectors automatically. Supplying `paths` replaces the active index with only
that selected snapshot rather than patching a larger index. Use `force: true` only for a deliberate
full re-embed or identity replacement. The recommended project instruction is:

Choose the profile explicitly. Use `nomic-v1.5` for Nomic Embed v1.5's task prefixes, `generic` for
models that expect unchanged inputs, or `custom` with all three prefix variables. emCP does not infer
behavior from a model name. Changing the profile requires `semantic_index` with `force: true` before
search can resume.

> Use `semantic_search` when locating code by behavior, responsibility, concept, identifiers, or
> architectural purpose. Use `grep` when you need exhaustive exact-string occurrences. After search identifies
> candidates, use `read` to inspect complete source files before drawing conclusions or making edits.

Exposing a tool does not guarantee that a model will select it. Clear tool descriptions and these
project instructions distinguish conceptual retrieval from exact-string search. Search results are
candidate chunks: inspect the complete source file before drawing conclusions or making edits.
