/**
 * Command line use, for checks without an MCP client:
 *   read <link | /abs/page.html | /abs/record.json> [--answers '<json>'] [--out /abs/plan.json] [--overwrite]
 *   lookup <words> [--type feat]
 * Prints JSON to stdout.
 */
import { loadIndex } from './sf2e/index-loader.js';
import { lookup } from './tools/lookup.js';
import { readCharacter } from './tools/read-character.js';

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function runCli(args: string[]): Promise<number> {
  const [command, target] = args;
  try {
    if (command === 'read' && target) {
      const answers = option(args, '--answers');
      const out = option(args, '--out');
      const isLink = /^https:\/\//.test(target);
      const result = await readCharacter(
        {
          ...(isLink ? { url: target } : { htmlFile: target }),
          ...(answers ? { answers: JSON.parse(answers) as Record<string, unknown> } : {}),
          ...(out ? { save_to: out } : {}),
          overwrite: args.includes('--overwrite'),
        },
        { index: loadIndex() }
      );
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return result.complete ? 0 : 2;
    }
    if (command === 'lookup' && target) {
      const type = option(args, '--type') as Parameters<typeof lookup>[0]['type'];
      process.stdout.write(
        `${JSON.stringify(lookup({ query: target, ...(type ? { type } : {}) }, loadIndex()), null, 2)}\n`
      );
      return 0;
    }
    process.stderr.write(
      'usage: demiplane-foundry-mcp                 (MCP server over stdio)\n' +
        '       demiplane-foundry-mcp read <link|/abs/file> [--answers <json>] [--out /abs/plan.json] [--overwrite]\n' +
        '       demiplane-foundry-mcp lookup <words> [--type feat|spell|item|...]\n'
    );
    return 64;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
