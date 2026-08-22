import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeEmbeddingServer {
  baseUrl: string;
  requests: { headers: IncomingMessage['headers']; body: unknown }[];
  close(): Promise<void>;
}

export interface FakeEmbeddingOptions {
  dimensions?: number;
  delayMs?: number;
  failuresBeforeSuccess?: number;
  responseFactory?: (input: string[], requestNumber: number) => unknown;
  failureFactory?:
    | ((input: string[], requestNumber: number) => { status: number; body: unknown } | undefined)
    | undefined;
}

export async function startFakeEmbeddingServer(
  options: FakeEmbeddingOptions = {},
): Promise<FakeEmbeddingServer> {
  const requests: FakeEmbeddingServer['requests'] = [];
  const dimensions = options.dimensions ?? 4;
  let requestNumber = 0;

  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    requestNumber += 1;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk as Uint8Array));
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { input?: unknown };
    requests.push({ headers: request.headers, body });
    const input = Array.isArray(body.input) ? body.input.map(String) : [];

    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    const customFailure = options.failureFactory?.(input, requestNumber);
    if (customFailure) {
      response.writeHead(customFailure.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(customFailure.body));
      return;
    }
    if (requestNumber <= (options.failuresBeforeSuccess ?? 0)) {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'temporarily unavailable' }));
      return;
    }

    const payload = options.responseFactory
      ? options.responseFactory(input, requestNumber)
      : {
          data: input
            .map((text, index) => ({
              index,
              embedding: Array.from(
                { length: dimensions },
                (_, dimension) => (text.length + dimension + 1) / 100,
              ),
            }))
            .reverse(),
        };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payload));
  };
  const server: Server = createServer((request, response) => {
    void handleRequest(request, response);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
