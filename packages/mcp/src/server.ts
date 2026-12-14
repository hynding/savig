/** Wires the Savig tool table (./tools) to the Model Context Protocol over stdio, holding one
 *  stateful session (the in-progress Project) for the connection. Thin transport layer — all tool
 *  logic + state lives in ./tools and is unit-tested there. */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { SAVIG_VERSION, createProject } from '@savig/engine';
import { tools, type Session } from './tools';
import { dispatchTool } from './editorLink';
import { describeSandbox, sandboxFromArgs, type FileSandbox } from './sandbox';

/** `sandbox` limits where file tools read and write (default: built from `--read-root` /
 *  `--write-root` in the process arguments, else the working folder; see ./sandbox). */
export function createSavigMcpServer(opts: { sandbox?: FileSandbox } = {}): { server: Server; session: Session } {
  const session: Session = { project: createProject(), sandbox: opts.sandbox ?? sandboxFromArgs(process.argv.slice(2)) };
  const server = new Server({ name: 'savig', version: SAVIG_VERSION }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    try {
      // runTool records a named undo step for every call that changes the document; with
      // connect_editor the edit goes to the desktop app's History instead (editorLink.ts).
      return (await dispatchTool(session, req.params.name, (req.params.arguments ?? {}) as Record<string, unknown>)) as CallToolResult;
    } catch (e) {
      return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
    }
  });

  return { server, session };
}

/** Start the server on stdio (the standard local-MCP transport — Claude Desktop / Claude Code). */
export async function runStdio(): Promise<void> {
  const { server, session } = createSavigMcpServer();
  // stdout is the protocol; the file-access summary goes to stderr (client logs).
  console.error(`savig-mcp: file access ${describeSandbox(session.sandbox!)}`);
  await server.connect(new StdioServerTransport());
}
