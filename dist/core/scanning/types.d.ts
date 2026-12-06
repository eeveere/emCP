export type SkipReason = 'binary' | 'excluded' | 'gitignored' | 'not-included' | 'path-escape' | 'symlink-cycle' | 'symlink-outside-root' | 'too-large' | 'unreadable';
export interface ScannedFile {
    path: string;
    absolutePath: string;
    language: string;
    size: number;
    content: string;
}
export interface SkippedFile {
    path: string;
    reason: SkipReason;
    detail?: string;
}
export interface ScanReport {
    root: string;
    files: ScannedFile[];
    skipped: SkippedFile[];
    warnings: string[];
}
export interface PreviewOptions {
    paths?: string[];
}
export interface IndexPreview {
    repositoryRoot: string;
    includedFileCount: number;
    excludedFileCount: number;
    estimatedBytes: number;
    languages: Record<string, number>;
    files: Pick<ScannedFile, 'path' | 'language' | 'size'>[];
    skippedFiles: SkippedFile[];
    warnings: string[];
}
export interface FileInfo {
    size: number;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
}
export interface RepositoryFileSystem {
    readDirectory(directoryPath: string): Promise<string[]>;
    lstat(filePath: string): Promise<FileInfo>;
    stat(filePath: string): Promise<FileInfo>;
    realpath(filePath: string): Promise<string>;
    readFile(filePath: string): Promise<Uint8Array>;
}
//# sourceMappingURL=types.d.ts.map