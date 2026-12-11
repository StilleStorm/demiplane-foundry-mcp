// The client of scripts/mcp-call.sh (runs inside its container): starts the server over
// stdio, lists the tools or calls one (TOOL, ARGS as JSON), prints the result.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'node',
  args: ['dist/src/index.js'],
  env: { ...process.env },
  stderr: 'inherit',
});
const client = new Client({ name: 'mcp-call', version: '1' });
await client.connect(transport);
try {
  if (process.env.TOOL === '--list') {
    for (const tool of (await client.listTools()).tools) console.log(tool.name);
  } else {
    const result = await client.callTool(
      { name: process.env.TOOL, arguments: JSON.parse(process.env.ARGS || '{}') },
      undefined,
      { timeout: 120000 }
    );
    for (const part of result.content ?? []) console.log(part.text ?? JSON.stringify(part));
    if (result.isError) process.exitCode = 1;
  }
} finally {
  await client.close();
}
