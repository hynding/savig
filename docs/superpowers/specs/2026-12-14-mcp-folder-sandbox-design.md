# MCP folder sandbox: design

Roadmap 16, item 5 (PR 12 of 12). The MCP server's file tools took any path an agent named, so a
prompt-injected or careless agent could read any file the user can (`add_data_table` returns
parsed rows, `open_file` and `import_lottie` describe contents) or overwrite any file
(`save_file`, `migrate_file`). AniCraft's MCP limits file access to a project folder; Savig now
does too.

## Rules

- **Roots.** `--read-root <dir>` and `--write-root <dir>`, each repeatable (`--flag=dir` works
  too). A write root is also readable. With neither flag, the working folder is both. Roots must
  exist; a missing one stops the server with `savig-mcp failed to start: --read-root X: no such
  folder` (exit 1). On start the server logs `savig-mcp: file access reads: …; writes: …` to stderr.
- **Checks after links.** A path is resolved against the working folder and then through
  `realpath`. For a file that doesn't exist yet, the longest existing ancestor is resolved and the
  rest appended. It must then sit inside a root's real path. So a symlink inside a root that points
  out of it is refused, and `..` can't climb out. The tool then does I/O on the checked real path.
  Comparison folds case on Windows and macOS.
- **Messages** name the tool, the path, the allowed folders and the flag that widens them, e.g.
  `save_file: /etc/x.savig is outside the folders this server may write (/home/me/proj). Start the
  server with --write-root <folder> to allow another folder.`

## Coverage

| Tool | Check |
|---|---|
| `open_file`, `import_lottie`, `add_image`, `lip_sync` (`path`), `bind_driver` (`wavPath`), `add_data_table` / `set_data_table` (`path`) | read |
| `import_image_sequence` | read the folder and every file in it (a link inside can point out), or each of `paths` |
| `save_file` (also the default path it was opened from) | write |
| `migrate_file` | read `path`; `check: true` stops there; otherwise write `output`, or `path` itself for an in-place rewrite (its `.vNN` backup goes beside it) |
| `connect_editor` | an agent-named `bridgeFile` is a read; the default `~/.savig/agent-bridge.json` (or `SAVIG_AGENT_BRIDGE_FILE`) is the server's own choice and exempt |

While connected to the desktop editor, tools still run in this process, so the same checks apply.
`open_file` / `save_file` are already refused there.

## Where it lives

- `packages/mcp/src/sandbox.ts`: `sandboxFromArgs`, `realPathOf`, `isWithin`, `checkRead`,
  `checkWrite`, `describeSandbox`.
- `Session.sandbox`: the stdio server (`createSavigMcpServer`) always sets one, from the process
  arguments unless one is passed in. A session without one (library use, unit tests) is
  unrestricted, as before.
- `.mcp.json` passes `--write-root .` so the repo folder is explicit.

The CLI is unchanged: its paths come from the person typing the command.
