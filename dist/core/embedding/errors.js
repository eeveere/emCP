export class EmbeddingError extends Error {
    code;
    details;
    constructor(message, code, options, details) {
        super(message, options);
        this.code = code;
        this.details = details;
        this.name = 'EmbeddingError';
    }
}
//# sourceMappingURL=errors.js.map