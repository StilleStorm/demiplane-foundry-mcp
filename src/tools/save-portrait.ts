/** demiplane-save-portrait: download a sheet's portrait into a file Foundry can use. */
import path from 'node:path';
import { z } from 'zod';
import { fetchPortrait } from '../demiplane/portrait.js';
import { checkTarget, foundryPath, IMAGE_TYPES, writeChecked } from '../files/safe-write.js';

export const savePortraitInput = {
  url: z.string().describe("The portrait link from demiplane-read-character's portrait.url"),
  filePath: z
    .string()
    .describe(
      'Absolute path of the image file; its extension must match the image (.png, .jpg, .webp, .gif)'
    ),
  overwrite: z
    .boolean()
    .optional()
    .describe('Replace an existing image file (never any other file)'),
};
const ArgsSchema = z.object(savePortraitInput);

export async function savePortrait(
  args: z.infer<typeof ArgsSchema>,
  deps: { fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv } = {}
): Promise<{ savedTo: string; mimeType: string; bytes: number; foundryPath: string | null }> {
  const all = Object.values(IMAGE_TYPES).flat();
  const overwrite = args.overwrite ?? false;
  const env = deps.env ?? process.env;
  const target = await checkTarget(args.filePath, 'image', all, overwrite, env);
  const { bytes, mimeType } = await fetchPortrait(args.url, deps.fetchImpl);
  if (!IMAGE_TYPES[mimeType].includes(path.extname(target).toLowerCase())) {
    throw new Error(
      `The portrait is ${mimeType}; save it as ${IMAGE_TYPES[mimeType].join(' or ')}, not ${path.extname(target)}`
    );
  }
  await writeChecked(target, bytes, overwrite);
  return {
    savedTo: target,
    mimeType,
    bytes: bytes.length,
    foundryPath: foundryPath(target, env.FOUNDRY_DATA),
  };
}
