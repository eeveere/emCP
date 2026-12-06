import { type RuntimeConfig } from '../../config/index.js';
import type { IndexPreview, PreviewOptions, RepositoryFileSystem, ScanReport } from './types.js';
export declare function scanRepository(config: RuntimeConfig, options?: PreviewOptions, fileSystem?: RepositoryFileSystem): Promise<ScanReport>;
export declare function previewRepository(config: RuntimeConfig, options?: PreviewOptions, fileSystem?: RepositoryFileSystem): Promise<IndexPreview>;
//# sourceMappingURL=scanner.d.ts.map