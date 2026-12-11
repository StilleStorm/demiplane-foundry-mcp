#!/usr/bin/env node
/**
 * demiplane-foundry-mcp over stdio. With arguments it is a command line instead
 * (src/cli.ts): `demiplane-foundry-mcp read <link|file> [--answers <json>] [--out <file>]`.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { runCli } from './cli.js';
import { createServer } from './server.js';

const args = process.argv.slice(2);
if (args.length > 0) {
  process.exitCode = await runCli(args);
} else {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
