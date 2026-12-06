import { ApplicationError } from '../result/index.js';
export class ExtractionError extends ApplicationError {
    constructor(message, code, details) {
        super(message, code, details);
        this.name = 'ExtractionError';
    }
}
export class InvalidChunkingOptionsError extends ExtractionError {
    constructor(message) {
        super(message, 'extraction.invalid-chunking-options');
        this.name = 'InvalidChunkingOptionsError';
    }
}
//# sourceMappingURL=errors.js.map