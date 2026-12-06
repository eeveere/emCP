#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSemanticCodeService } from './app.js';
import { ConfigurationError, loadConfig } from './config/index.js';
import { runCli } from './cli/main.js';
export { createSemanticCodeService } from './app.js';
export * from './config/index.js';
export * from './core/index.js';
export * from './mcp/index.js';
async function main() {
    try {
        const config = await loadConfig();
        const service = createSemanticCodeService(config);
        process.exitCode = await runCli(process.argv.slice(2), config, service);
        if (!process.argv.slice(2).includes('serve'))
            await service.close();
    }
    catch (error) {
        const prefix = error instanceof ConfigurationError ? 'Configuration error' : 'Fatal error';
        process.stderr.write(`${prefix}: ${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    }
}
function isMainModule() {
    const entryPath = process.argv[1];
    if (!entryPath)
        return false;
    try {
        return realpathSync.native(entryPath) === realpathSync.native(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
}
if (isMainModule())
    void main();
//# sourceMappingURL=index.js.map