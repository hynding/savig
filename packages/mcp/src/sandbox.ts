/** File sandbox for the MCP server (roadmap 16, spec 2026-12-14-mcp-folder-sandbox). Agents name
 *  paths in tool calls, so the server only reads inside its read roots and only writes inside
 *  its write roots: by default the folder it was started in. `--read-root <dir>` and
 *  `--write-root <dir>` (repeatable) replace those defaults; a write root is readable too.
 *  Paths are checked after resolving symlinks (of the longest part that exists, for a file
 *  about to be created), so a link inside a root can't reach outside it. */
import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface FileSandbox {
  /** Real paths of the folders the server may read (write roots included). */
  readRoots: string[];
  /** Real paths of the folders the server may write. */
  writeRoots: string[];
}

/** The real path of `p`, or for a path that doesn't exist yet, the real path of its longest
 *  existing ancestor with the rest appended. */
export function realPathOf(p: string): string {
  const rest: string[] = [];
  let cur = resolve(p);
  for (;;) {
    try {
      const real = realpathSync.native(cur);
      return rest.length ? join(real, ...rest.reverse()) : real;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw e;
      const parent = dirname(cur);
      if (parent === cur) return resolve(p);
      rest.push(basename(cur));
      cur = parent;
    }
  }
}

const fold = (p: string) => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);

/** Whether `p` is `root` or inside it (both real paths). */
export function isWithin(root: string, p: string): boolean {
  const rel = relative(fold(root), fold(p));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function rootOf(dir: string, flag: string): string {
  const abs = resolve(dir);
  let real: string;
  try {
    real = realpathSync.native(abs);
  } catch {
    throw new Error(`${flag} ${dir}: no such folder`);
  }
  if (!statSync(real).isDirectory()) throw new Error(`${flag} ${dir}: not a folder`);
  return real;
}

/** Build the sandbox from the server's command line (`--read-root` / `--write-root`, repeatable,
 *  as `--flag dir` or `--flag=dir`). Neither given = the working folder for both. */
export function sandboxFromArgs(argv: readonly string[], cwd: string = process.cwd()): FileSandbox {
  const reads: string[] = [];
  const writes: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const m = /^--(read|write)-root(?:=(.*))?$/.exec(arg);
    if (!m) continue;
    const value = m[2] ?? argv[++i];
    if (value === undefined || value === '') throw new Error(`--${m[1]}-root needs a folder`);
    (m[1] === 'read' ? reads : writes).push(rootOf(resolve(cwd, value), `--${m[1]}-root`));
  }
  if (reads.length === 0 && writes.length === 0) {
    const here = rootOf(cwd, 'working folder');
    return { readRoots: [here], writeRoots: [here] };
  }
  const uniq = (xs: string[]) => [...new Set(xs)];
  return { readRoots: uniq([...reads, ...writes]), writeRoots: uniq(writes) };
}

function describeRoots(roots: string[]): string {
  return roots.length ? roots.join(', ') : 'none';
}

/** Check a path a tool is about to read; returns its real path. Throws a message that names the
 *  allowed folders and the flag that widens them. No sandbox = the resolved path, unchecked. */
export function checkRead(sandbox: FileSandbox | undefined, p: string, tool: string): string {
  if (!sandbox) return resolve(p);
  const real = realPathOf(p);
  if (sandbox.readRoots.some((r) => isWithin(r, real))) return real;
  throw new Error(
    `${tool}: ${resolve(p)} is outside the folders this server may read (${describeRoots(sandbox.readRoots)}). ` +
      'Start the server with --read-root <folder> to allow another folder.',
  );
}

/** Check a path a tool is about to write (or create); returns its real path. */
export function checkWrite(sandbox: FileSandbox | undefined, p: string, tool: string): string {
  if (!sandbox) return resolve(p);
  const real = realPathOf(p);
  if (sandbox.writeRoots.some((r) => isWithin(r, real))) return real;
  throw new Error(
    `${tool}: ${resolve(p)} is outside the folders this server may write (${describeRoots(sandbox.writeRoots)}). ` +
      'Start the server with --write-root <folder> to allow another folder.',
  );
}

/** One-line summary for the server's startup log. */
export function describeSandbox(sandbox: FileSandbox): string {
  return `reads: ${describeRoots(sandbox.readRoots)}; writes: ${describeRoots(sandbox.writeRoots)}`;
}
