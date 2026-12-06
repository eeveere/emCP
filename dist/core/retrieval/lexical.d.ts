import { type Result } from '../result/index.js';
import { type LexicalSearchEngine, type LexicalSearchMatch, type LexicalSearchRequest } from './types.js';
export declare function buildLexicalMatchExpression(query: string): string | undefined;
export declare class SQLiteFts5LexicalSearch implements LexicalSearchEngine {
    search(request: LexicalSearchRequest): Result<readonly LexicalSearchMatch[]>;
}
//# sourceMappingURL=lexical.d.ts.map