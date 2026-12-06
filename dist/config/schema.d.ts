import { z } from 'zod';
export declare const DEFAULT_EXCLUDES: readonly [".git/**", "node_modules/**", "bin/**", "obj/**", "dist/**", "build/**", "coverage/**", ".semantic-index/**", ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "credentials*", "secrets*", "**/*.min.js", "**/*.lock"];
export declare const repositoryConfigSchema: z.ZodObject<{
    include: z.ZodDefault<z.ZodArray<z.ZodString>>;
    exclude: z.ZodDefault<z.ZodArray<z.ZodString>>;
    chunking: z.ZodDefault<z.ZodObject<{
        targetTokens: z.ZodDefault<z.ZodNumber>;
        maximumTokens: z.ZodDefault<z.ZodNumber>;
        overlapTokens: z.ZodDefault<z.ZodNumber>;
    }, z.core.$strip>>;
    search: z.ZodDefault<z.ZodObject<{
        semanticCandidates: z.ZodDefault<z.ZodNumber>;
        lexicalCandidates: z.ZodDefault<z.ZodNumber>;
        defaultResults: z.ZodDefault<z.ZodNumber>;
        maximumResults: z.ZodDefault<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const logLevelSchema: z.ZodEnum<{
    error: "error";
    trace: "trace";
    debug: "debug";
    info: "info";
    warn: "warn";
    silent: "silent";
}>;
export declare const runtimeConfigSchema: z.ZodObject<{
    root: z.ZodString;
    databasePath: z.ZodString;
    embedding: z.ZodObject<{
        baseUrl: z.ZodURL;
        model: z.ZodString;
        apiKey: z.ZodOptional<z.ZodString>;
        batchSize: z.ZodNumber;
        maximumBatchInputs: z.ZodOptional<z.ZodNumber>;
        maximumInputTokens: z.ZodOptional<z.ZodNumber>;
        adaptiveBatching: z.ZodBoolean;
        profile: z.ZodDiscriminatedUnion<[z.ZodObject<{
            id: z.ZodLiteral<"generic">;
        }, z.core.$strip>, z.ZodObject<{
            id: z.ZodLiteral<"nomic-v1.5">;
        }, z.core.$strip>, z.ZodObject<{
            id: z.ZodLiteral<"custom">;
            documentPrefix: z.ZodString;
            queryPrefix: z.ZodString;
            diagnosticPrefix: z.ZodString;
        }, z.core.$strip>], "id">;
        timeoutMs: z.ZodNumber;
        maximumRetries: z.ZodNumber;
    }, z.core.$strip>;
    maximumFileBytes: z.ZodNumber;
    logLevel: z.ZodEnum<{
        error: "error";
        trace: "trace";
        debug: "debug";
        info: "info";
        warn: "warn";
        silent: "silent";
    }>;
    repository: z.ZodObject<{
        include: z.ZodDefault<z.ZodArray<z.ZodString>>;
        exclude: z.ZodDefault<z.ZodArray<z.ZodString>>;
        chunking: z.ZodDefault<z.ZodObject<{
            targetTokens: z.ZodDefault<z.ZodNumber>;
            maximumTokens: z.ZodDefault<z.ZodNumber>;
            overlapTokens: z.ZodDefault<z.ZodNumber>;
        }, z.core.$strip>>;
        search: z.ZodDefault<z.ZodObject<{
            semanticCandidates: z.ZodDefault<z.ZodNumber>;
            lexicalCandidates: z.ZodDefault<z.ZodNumber>;
            defaultResults: z.ZodDefault<z.ZodNumber>;
            maximumResults: z.ZodDefault<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export type RepositoryConfig = z.infer<typeof repositoryConfigSchema>;
export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>;
//# sourceMappingURL=schema.d.ts.map