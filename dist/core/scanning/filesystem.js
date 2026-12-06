import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
function toFileInfo(value) {
    return {
        size: Number(value.size),
        isFile: () => value.isFile(),
        isDirectory: () => value.isDirectory(),
        isSymbolicLink: () => value.isSymbolicLink(),
    };
}
export const nodeRepositoryFileSystem = {
    readDirectory: async (directoryPath) => readdir(directoryPath),
    lstat: async (filePath) => toFileInfo(await lstat(filePath)),
    stat: async (filePath) => toFileInfo(await stat(filePath)),
    realpath,
    readFile,
};
//# sourceMappingURL=filesystem.js.map