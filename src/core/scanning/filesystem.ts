import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
import type { FileInfo, RepositoryFileSystem } from './types.js';

function toFileInfo(value: Awaited<ReturnType<typeof stat>>): FileInfo {
  return {
    size: Number(value.size),
    isFile: () => value.isFile(),
    isDirectory: () => value.isDirectory(),
    isSymbolicLink: () => value.isSymbolicLink(),
  };
}

export const nodeRepositoryFileSystem: RepositoryFileSystem = {
  readDirectory: async (directoryPath) => readdir(directoryPath),
  lstat: async (filePath) => toFileInfo(await lstat(filePath)),
  stat: async (filePath) => toFileInfo(await stat(filePath)),
  realpath,
  readFile,
};
