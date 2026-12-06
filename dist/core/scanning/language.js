import path from 'node:path';
const LANGUAGE_BY_EXTENSION = {
    '.c': 'c',
    '.cc': 'cpp',
    '.cpp': 'cpp',
    '.cs': 'csharp',
    '.css': 'css',
    '.go': 'go',
    '.h': 'c',
    '.hpp': 'cpp',
    '.html': 'html',
    '.java': 'java',
    '.js': 'javascript',
    '.json': 'json',
    '.jsx': 'javascriptreact',
    '.kt': 'kotlin',
    '.md': 'markdown',
    '.mjs': 'javascript',
    '.php': 'php',
    '.ps1': 'powershell',
    '.py': 'python',
    '.rb': 'ruby',
    '.rs': 'rust',
    '.sh': 'shell',
    '.sql': 'sql',
    '.swift': 'swift',
    '.toml': 'toml',
    '.ts': 'typescript',
    '.tsx': 'typescriptreact',
    '.vue': 'vue',
    '.xml': 'xml',
    '.yaml': 'yaml',
    '.yml': 'yaml',
};
const LANGUAGE_BY_FILENAME = {
    dockerfile: 'dockerfile',
    makefile: 'makefile',
    rakefile: 'ruby',
};
export function detectLanguage(repositoryPath) {
    const filename = path.posix.basename(repositoryPath).toLowerCase();
    const filenameLanguage = Object.hasOwn(LANGUAGE_BY_FILENAME, filename)
        ? LANGUAGE_BY_FILENAME[filename]
        : undefined;
    const extension = path.posix.extname(filename);
    const extensionLanguage = Object.hasOwn(LANGUAGE_BY_EXTENSION, extension)
        ? LANGUAGE_BY_EXTENSION[extension]
        : undefined;
    return filenameLanguage ?? extensionLanguage ?? 'text';
}
//# sourceMappingURL=language.js.map