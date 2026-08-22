import { ApplicationError } from '../result/index.js';

export class IndexingError extends ApplicationError {
  public constructor(
    message: string,
    code: string,
    details?: Record<string, number | string>,
    options?: ErrorOptions,
  ) {
    super(message, code, details, options);
    this.name = 'IndexingError';
  }
}

export class IndexStorageError extends IndexingError {
  public constructor(
    message: string,
    details?: Record<string, number | string>,
    options?: ErrorOptions,
  ) {
    super(message, 'index.storage', details, options);
    this.name = 'IndexStorageError';
  }
}

export class IndexIdentityMismatchError extends IndexingError {
  public constructor() {
    super(
      'The active index identity does not match the configured embedding pipeline; use rebuild --force to create a new generation',
      'index.identity_mismatch',
    );
    this.name = 'IndexIdentityMismatchError';
  }
}

export class IndexBusyError extends IndexingError {
  public constructor(ownerPid?: number) {
    super(
      'Another process is already building an index generation',
      'index.busy',
      ownerPid === undefined ? undefined : { ownerPid },
    );
    this.name = 'IndexBusyError';
  }
}

export class IndexGenerationChangedError extends IndexingError {
  public constructor() {
    super(
      'The active index generation changed while this build was being planned; retry the index operation',
      'index.generation_changed',
    );
    this.name = 'IndexGenerationChangedError';
  }
}

export class InvalidVectorError extends IndexingError {
  public constructor(message: string, details?: Record<string, number | string>) {
    super(message, 'index.invalid_vector', details);
    this.name = 'InvalidVectorError';
  }
}

export class InvalidIndexIdentityError extends IndexingError {
  public constructor(message: string) {
    super(message, 'index.invalid_identity');
    this.name = 'InvalidIndexIdentityError';
  }
}

export class UnsupportedIndexSchemaError extends IndexingError {
  public constructor(foundVersion: number, supportedVersion: number) {
    super(
      `Index schema version ${foundVersion} is newer than supported version ${supportedVersion}`,
      'index.unsupported_schema',
      { foundVersion, supportedVersion },
    );
    this.name = 'UnsupportedIndexSchemaError';
  }
}

export class UnrecognizedIndexDatabaseError extends IndexingError {
  public constructor() {
    super(
      'The configured database contains an unrecognized schema and will not be modified',
      'index.unrecognized_database',
    );
    this.name = 'UnrecognizedIndexDatabaseError';
  }
}
