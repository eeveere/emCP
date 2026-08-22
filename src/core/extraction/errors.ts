import { ApplicationError } from '../result/index.js';

export class ExtractionError extends ApplicationError {
  public constructor(message: string, code: string, details?: Record<string, number | string>) {
    super(message, code, details);
    this.name = 'ExtractionError';
  }
}

export class InvalidChunkingOptionsError extends ExtractionError {
  public constructor(message: string) {
    super(message, 'extraction.invalid-chunking-options');
    this.name = 'InvalidChunkingOptionsError';
  }
}
