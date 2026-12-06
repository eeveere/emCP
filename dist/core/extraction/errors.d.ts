import { ApplicationError } from '../result/index.js';
export declare class ExtractionError extends ApplicationError {
    constructor(message: string, code: string, details?: Record<string, number | string>);
}
export declare class InvalidChunkingOptionsError extends ExtractionError {
    constructor(message: string);
}
//# sourceMappingURL=errors.d.ts.map