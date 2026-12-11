/** The MCP server: four tools over one sf2e index. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { RecordCache } from './demiplane/cache.js';
import { loadIndex, type Sf2eIndex } from './sf2e/index-loader.js';
import { lookup, lookupInput } from './tools/lookup.js';
import { readCharacter, readCharacterInput } from './tools/read-character.js';
import { savePlan, savePlanInput } from './tools/save-plan.js';
import { savePortrait, savePortraitInput } from './tools/save-portrait.js';
import { VERSION } from './version.js';

export interface ServerDeps {
  index?: () => Sf2eIndex;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

async function run(fn: () => unknown): Promise<CallToolResult> {
  try {
    const value = await fn();
    return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { isError: true, content: [{ type: 'text', text: message }] };
  }
}

export function createServer(deps: ServerDeps = {}): McpServer {
  const env = deps.env ?? process.env;
  const index = deps.index ?? (() => loadIndex(env));
  const fetchImpl = deps.fetchImpl ?? fetch;
  const cache = new RecordCache();
  const server = new McpServer({ name: 'demiplane-foundry-mcp', version: VERSION });

  server.registerTool(
    'demiplane-read-character',
    {
      title: 'Read a Demiplane Starfinder 2e character',
      description:
        'Reads a Starfinder 2e character from a publicly shared Demiplane sheet link (one ' +
        'anonymous request, no login) and returns a build plan for the Foundry bridge tool ' +
        "sf2e-build-character, checked offline with the bridge's own build check. Also " +
        'returns: complete (the plan builds as is), openQuestions (what the sheet does not ' +
        'say; ask the user, never guess, and call again with answers keyed by question id), ' +
        'assumptions, unmapped content, warnings, and whether the sheet has a portrait. ' +
        'Answering does not fetch the sheet again: the server keeps a fetched record in memory ' +
        'for an hour (call again with the same url and answers), and save_record/recordFile ' +
        "keep it in a local file (the player's data: never share it). With DEMIPLANE_OUT set, " +
        'files are written only under it. ' +
        "Unofficial: Demiplane's page format is undocumented and may change.",
      inputSchema: readCharacterInput,
      // Reads Demiplane (open world); writes files with save_record / save_to, and with
      // overwrite replaces an earlier one of the same kind.
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    args => run(() => readCharacter(args, { index: index(), fetchImpl, cache, env }))
  );

  server.registerTool(
    'demiplane-save-plan',
    {
      title: 'Save a build plan to a file',
      description:
        "Writes a build plan to an absolute .json path, only if it fits the bridge's plan " +
        "schema and passes the bridge's build check (allow_incomplete: true writes it anyway). " +
        'An existing file is replaced only with overwrite: true and only if it already holds a ' +
        'plan. With DEMIPLANE_OUT set, only under it. Useful when the bridge reads plans by ' +
        'filePath on a shared file system.',
      inputSchema: savePlanInput,
      // Local file only; with overwrite it replaces an earlier plan.
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    args => run(() => savePlan(args, { index: index(), env }))
  );

  server.registerTool(
    'demiplane-save-portrait',
    {
      title: "Save a sheet's portrait",
      description:
        "Downloads a character's portrait (the link demiplane-read-character returns, https " +
        'from Demiplane image hosts only, at most 8 MB, PNG/JPEG/GIF/WebP checked by its ' +
        "bytes) to an absolute path. The portrait is a player's image: whether to import it " +
        "is the GM's call, so always ask first. With FOUNDRY_DATA set and the file under " +
        'its Data folder, returns the path Foundry uses (foundryPath).',
      inputSchema: savePortraitInput,
      // Downloads from Demiplane's image host; with overwrite it replaces an earlier image.
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    args => run(() => savePortrait(args, { fetchImpl, env }))
  );

  server.registerTool(
    'demiplane-lookup',
    {
      title: 'Search the sf2e compendium index',
      description:
        'Searches the sf2e compendium index the reader uses (slugs, names, levels, traits), ' +
        'e.g. to list the feats that can answer an open feat slot.',
      inputSchema: lookupInput,
      // The bundled index only.
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    args => run(() => lookup(args, index()))
  );
  return server;
}
