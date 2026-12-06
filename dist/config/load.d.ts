import { type RuntimeConfig } from './schema.js';
export interface LoadConfigOptions {
    env?: NodeJS.ProcessEnv;
    cwd?: string;
}
export declare class ConfigurationError extends Error {
    constructor(message: string, options?: ErrorOptions);
}
export declare function loadConfig(options?: LoadConfigOptions): Promise<RuntimeConfig>;
//# sourceMappingURL=load.d.ts.map