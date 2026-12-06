import { z } from 'zod';
export const DEFAULT_EXCLUDES = [
    '.git/**',
    'node_modules/**',
    'bin/**',
    'obj/**',
    'dist/**',
    'build/**',
    'coverage/**',
    '.semantic-index/**',
    '.env',
    '.env.*',
    '*.pem',
    '*.key',
    '*.p12',
    '*.pfx',
    'credentials*',
    'secrets*',
    '**/*.min.js',
    '**/*.lock',
];
const positiveInteger = z.number().int().positive();
export const repositoryConfigSchema = z
    .object({
    include: z.array(z.string().min(1)).default(['src/**/*', 'docs/**/*', '*.md']),
    exclude: z.array(z.string().min(1)).default([...DEFAULT_EXCLUDES]),
    chunking: z
        .object({
        targetTokens: positiveInteger.default(600),
        maximumTokens: positiveInteger.default(900),
        overlapTokens: z.number().int().nonnegative().default(100),
    })
        .default({ targetTokens: 600, maximumTokens: 900, overlapTokens: 100 }),
    search: z
        .object({
        semanticCandidates: positiveInteger.default(30),
        lexicalCandidates: positiveInteger.default(30),
        defaultResults: positiveInteger.max(20).default(8),
        maximumResults: positiveInteger.max(100).default(20),
    })
        .default({
        semanticCandidates: 30,
        lexicalCandidates: 30,
        defaultResults: 8,
        maximumResults: 20,
    }),
})
    .superRefine((value, context) => {
    if (value.chunking.maximumTokens < value.chunking.targetTokens) {
        context.addIssue({
            code: 'custom',
            path: ['chunking', 'maximumTokens'],
            message: 'must be greater than or equal to targetTokens',
        });
    }
    if (value.chunking.overlapTokens >= value.chunking.maximumTokens) {
        context.addIssue({
            code: 'custom',
            path: ['chunking', 'overlapTokens'],
            message: 'must be less than maximumTokens',
        });
    }
    if (value.search.defaultResults > value.search.maximumResults) {
        context.addIssue({
            code: 'custom',
            path: ['search', 'defaultResults'],
            message: 'must be less than or equal to maximumResults',
        });
    }
});
export const logLevelSchema = z.enum(['trace', 'debug', 'info', 'warn', 'error', 'silent']);
const embeddingProfileSchema = z.discriminatedUnion('id', [
    z.object({ id: z.literal('generic') }),
    z.object({ id: z.literal('nomic-v1.5') }),
    z.object({
        id: z.literal('custom'),
        documentPrefix: z.string().max(256),
        queryPrefix: z.string().max(256),
        diagnosticPrefix: z.string().max(256),
    }),
]);
export const runtimeConfigSchema = z.object({
    root: z.string().min(1),
    databasePath: z.string().min(1),
    embedding: z.object({
        baseUrl: z
            .url()
            .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), {
            message: 'must use http or https',
        })
            .refine((value) => {
            const url = new URL(value);
            return url.username === '' && url.password === '';
        }, { message: 'must not contain credentials' }),
        model: z.string().trim().min(1),
        apiKey: z.string().min(1).optional(),
        batchSize: positiveInteger.max(256),
        maximumBatchInputs: positiveInteger.max(256).optional(),
        maximumInputTokens: positiveInteger.optional(),
        adaptiveBatching: z.boolean(),
        profile: embeddingProfileSchema,
        timeoutMs: positiveInteger,
        maximumRetries: z.number().int().min(0).max(5),
    }),
    maximumFileBytes: positiveInteger,
    logLevel: logLevelSchema,
    repository: repositoryConfigSchema,
});
//# sourceMappingURL=schema.js.map