import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createMcpServer } from './server.js';
export function serveMcpStdio(config, service) {
    const handle = serveStdio(() => createMcpServer(config, service));
    const close = () => {
        void Promise.allSettled([handle.close(), service.close()]);
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    process.stdin.once('end', close);
    console.error('semantic-code-mcp listening on stdio');
    return handle;
}
//# sourceMappingURL=stdio.js.map