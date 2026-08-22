export class EmbeddingError extends Error {
  public constructor(
    message: string,
    public readonly code:
      | 'aborted'
      | 'authentication'
      | 'batch-capacity'
      | 'configuration'
      | 'http'
      | 'input-too-large'
      | 'malformed-response'
      | 'timeout'
      | 'unreachable',
    options?: ErrorOptions,
    public readonly details?: Readonly<Record<string, number | string>>,
  ) {
    super(message, options);
    this.name = 'EmbeddingError';
  }
}
