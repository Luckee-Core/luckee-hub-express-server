import fs from 'fs';
import path from 'path';

export type WriteProjectWorkspaceFileResult =
  | { status: 'written'; added: string[] }
  | { status: 'updated'; added: string[] }
  | { status: 'unchanged'; added: [] }
  | { status: 'unreadable'; added: [] };

type CursorWorkspaceFile = {
  folders?: Array<{ path?: string; name?: string }>;
  [key: string]: unknown;
};

/**
 * Remove // and block comments and trailing commas so a hand-edited
 * `.code-workspace` (JSONC) parses as JSON. Leaves string contents alone.
 */
const stripJsonc = (text: string): string => {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inString) {
      out += char;
      if (char === '\\') {
        out += next ?? '';
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
    } else if (char === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (char === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
};

const toFolderPath = (workspaceDir: string, repoDir: string): string =>
  path.relative(workspaceDir, repoDir) || '.';

/**
 * Make sure `workspaceFile` lists every folder in `repoDirs`.
 * Creates the file when it is missing. When it exists, appends only the repo
 * folders it lacks and keeps every other folder and setting already in it.
 */
export const writeProjectWorkspaceFile = (
  workspaceFile: string,
  repoDirs: string[],
): WriteProjectWorkspaceFileResult => {
  const workspaceDir = path.dirname(workspaceFile);

  if (!fs.existsSync(workspaceFile)) {
    const folders = repoDirs.map((dir) => ({ path: toFolderPath(workspaceDir, dir) }));
    fs.writeFileSync(workspaceFile, `${JSON.stringify({ folders }, null, 2)}\n`);
    return { status: 'written', added: folders.map((folder) => folder.path) };
  }

  let workspace: CursorWorkspaceFile;
  try {
    workspace = JSON.parse(stripJsonc(fs.readFileSync(workspaceFile, 'utf8'))) as CursorWorkspaceFile;
  } catch {
    return { status: 'unreadable', added: [] };
  }

  const folders = Array.isArray(workspace.folders) ? workspace.folders : [];
  const listed = new Set(
    folders
      .map((folder) => folder.path)
      .filter((folderPath): folderPath is string => typeof folderPath === 'string')
      .map((folderPath) => path.resolve(workspaceDir, folderPath)),
  );

  const added = repoDirs
    .filter((dir) => !listed.has(path.resolve(dir)))
    .map((dir) => toFolderPath(workspaceDir, dir));
  if (added.length === 0) {
    return { status: 'unchanged', added: [] };
  }

  const next: CursorWorkspaceFile = {
    ...workspace,
    folders: [...folders, ...added.map((folderPath) => ({ path: folderPath }))],
  };
  fs.writeFileSync(workspaceFile, `${JSON.stringify(next, null, 2)}\n`);
  return { status: 'updated', added };
};

/**
 * Resolve the default Cursor workspace path for a hub-managed project folder.
 */
export const resolveProjectWorkspaceFilePath = (projectRoot: string, projectId: string): string =>
  path.join(projectRoot, `${projectId}.code-workspace`);
