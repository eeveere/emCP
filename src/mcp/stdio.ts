import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio';
import type { RuntimeConfig } from '../config/index.js';
import type { SemanticCodeService } from '../app.js';
import { createMcpServer } from './server.js';

export function serveMcpStdio(
  config: RuntimeConfig,
  service: SemanticCodeService,
): StdioServerHandle {
  const handle = serveStdio(() => createMcpServer(config, service));
  const close = (): void => {
    void Promise.allSettled([handle.close(), service.close()]);
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  process.stdin.once('end', close);
  console.error('semantic-code-mcp listening on stdio');
  return handle;
}
