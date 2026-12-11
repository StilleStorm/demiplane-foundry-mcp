/**
 * demiplane-read-character: a shared Demiplane sheet (link, or a saved page/record file)
 * -> a build plan for the bridge's sf2e-build-character, with what is open, assumed,
 * unmapped and why. At most one anonymous GET per sheet: no login, no cookies. A fetched
 * record is kept in memory (RecordCache), so answering its questions needs no new request;
 * save_record keeps it in a file (the player's data: local only) for later calls.
 */
import { readFile, stat } from 'node:fs/promises';
import { z } from 'zod';
import type { RecordCache } from '../demiplane/cache.js';
import { fetchSheet } from '../demiplane/fetch.js';
import { findRecord, flightStream } from '../demiplane/flight.js';
import { portraitUrl } from '../demiplane/portrait.js';
import { isRecord, RecordView, type DemiplaneRecord } from '../demiplane/record.js';
import { parseSheetUrl } from '../demiplane/url.js';
import { checkReadable, checkTarget, writeChecked, writePlanFile } from '../files/safe-write.js';
import { readRecord, type ReadResult } from '../read.js';
import type { Sf2eIndex } from '../sf2e/index-loader.js';

export const readCharacterInput = {
  url: z
    .string()
    .optional()
    .describe(
      'The shared sheet link: https://app.demiplane.com/nexus/starfinder2e/character-sheet/<id>'
    ),
  htmlFile: z
    .string()
    .optional()
    .describe(
      'Instead of fetching: an absolute path to a saved sheet page (.html) or record (.json). ' +
        'With url too, the record of that character is taken from the page.'
    ),
  recordFile: z
    .string()
    .optional()
    .describe('Instead of fetching: a record saved earlier with save_record (absolute path)'),
  answers: z
    .record(z.unknown())
    .optional()
    .describe(
      'Answers to openQuestions of an earlier call, by question id, e.g. ' +
        '{"feats.class.1": "mobile-aim", "choices.sniper.bonusFeat": "keep-them-in-your-sights"}. ' +
        'An unknown id is an error.'
    ),
  refresh: z
    .boolean()
    .optional()
    .describe('Fetch the sheet again even if this server read it in the last hour'),
  save_record: z
    .string()
    .optional()
    .describe(
      'Also write the extracted record to this absolute .json path, to answer later with ' +
        "recordFile and no new request. It holds the player's sheet: keep it local, never share it."
    ),
  save_to: z
    .string()
    .optional()
    .describe('Also write the plan to this absolute .json path (only a complete plan)'),
  allow_incomplete: z
    .boolean()
    .optional()
    .describe('With save_to: write the plan even if it is not complete'),
  overwrite: z
    .boolean()
    .optional()
    .describe('Replace an existing file at save_to / save_record (only a file of the same kind)'),
};

const ArgsSchema = z.object(readCharacterInput);
export type ReadCharacterArgs = z.infer<typeof ArgsSchema>;

const MAX_FILE_BYTES = 20 * 1024 * 1024;

async function recordFromFile(
  file: string,
  url: string | undefined,
  env: NodeJS.ProcessEnv
): Promise<DemiplaneRecord> {
  const path = await checkReadable(file, env);
  const info = await stat(path);
  if (!info.isFile() || info.size > MAX_FILE_BYTES) {
    throw new Error(`${path} is not a file of at most 20 MB`);
  }
  const text = await readFile(path, 'utf8');
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{')) {
    const value = JSON.parse(text) as unknown;
    const candidate = (value as { record?: unknown }).record ?? value;
    if (isRecord(candidate)) return candidate;
    throw new Error(`${path} holds JSON that is not a Demiplane character record`);
  }
  const stream = flightStream(text);
  const ids = url
    ? [parseSheetUrl(url).characterId]
    : [...new Set(stream.match(/"uuid":"([0-9a-f-]{36})"/g)?.map(m => m.slice(8, -1)) ?? [])];
  for (const id of ids) {
    const record = findRecord(stream, id);
    if (record) return record;
  }
  throw new Error(`${path} holds no Demiplane character record`);
}

export interface ReadCharacterOutput extends Omit<ReadResult, 'freeArchetype'> {
  source: {
    url: string | null;
    characterId: string;
    sheetName: string | null;
    /** fetched: one GET now; memory: read earlier by this server; file: htmlFile/recordFile. */
    from: 'fetched' | 'memory' | 'file';
  };
  index: { version: string; source: string };
  portrait: { available: boolean; url: string | null };
  savedTo?: string;
  savedRecord?: string;
  next: string;
}

export interface ReadCharacterDeps {
  index: Sf2eIndex;
  fetchImpl?: typeof fetch;
  cache?: RecordCache;
  env?: NodeJS.ProcessEnv;
}

export async function readCharacter(
  args: ReadCharacterArgs,
  deps: ReadCharacterDeps
): Promise<ReadCharacterOutput> {
  const env = deps.env ?? process.env;
  const file = args.recordFile ?? args.htmlFile;
  if (args.recordFile && args.htmlFile) throw new Error('Give recordFile or htmlFile, not both');
  if (!args.url && !file)
    throw new Error('Give url (the shared sheet link), recordFile or htmlFile');
  let record: DemiplaneRecord;
  let url: string | null = args.url ? parseSheetUrl(args.url).url : null;
  let from: ReadCharacterOutput['source']['from'];
  if (file) {
    record = await recordFromFile(file, args.url, env);
    from = 'file';
  } else {
    const link = parseSheetUrl(args.url!);
    const cached = args.refresh ? null : (deps.cache?.get(link.characterId) ?? null);
    if (cached) {
      record = cached;
      from = 'memory';
    } else {
      const fetched = await fetchSheet(args.url!, deps.fetchImpl);
      record = fetched.record;
      url = fetched.link.url;
      deps.cache?.set(link.characterId, record);
      from = 'fetched';
    }
  }
  const result = await readRecord(record, deps.index, args.answers ?? {});
  const view = new RecordView(record);
  const avatar = portraitUrl(view);
  const overwrite = args.overwrite ?? false;

  let savedRecord: string | undefined;
  if (args.save_record) {
    const target = await checkTarget(args.save_record, 'record', ['.json'], overwrite, env);
    await writeChecked(target, `${JSON.stringify(record)}\n`, overwrite);
    savedRecord = target;
  }
  let savedTo: string | undefined;
  if (args.save_to) {
    if (!result.complete && !args.allow_incomplete) {
      throw new Error(
        'The plan is not complete (see openQuestions / offlineCheck.problems), so it was not ' +
          'saved: answer the questions and call again, or pass allow_incomplete: true'
      );
    }
    savedTo = await writePlanFile(result.plan, args.save_to, overwrite, env);
  }

  const { freeArchetype, ...rest } = result;
  const steps: string[] = [];
  if (!result.complete) {
    const again = savedRecord
      ? `recordFile: "${savedRecord}"`
      : from === 'file'
        ? `the same ${args.recordFile ? 'recordFile' : 'htmlFile'}`
        : 'the same url (this server keeps the record in memory for an hour, so that is no new ' +
          'request to Demiplane; to keep it longer, pass save_record and later recordFile)';
    steps.push(
      'Ask the user the required openQuestions (never guess them), then call again with ' +
        `${again} and answers keyed by question id.`
    );
  } else {
    steps.push(
      'Pass the plan to sf2e-build-character as jsonPayload with dry_run: true, then without dry_run ' +
        '(filePath only if the bridge sees this file system: a docker container does not see host paths).'
    );
  }
  if (result.openQuestions.some(q => q.optional)) {
    steps.push('Optional questions (signature spells, open feat slots) can be answered or left.');
  }
  if (freeArchetype) steps.push('Turn on the Free Archetype variant in Foundry before building.');
  if (avatar) {
    steps.push(
      'The sheet has a portrait: ask the GM whether to import it (demiplane-save-portrait) and whether the token should be round; never decide for them.'
    );
  }
  if (savedRecord) {
    steps.push(
      `${savedRecord} holds the player's sheet data: keep it local and delete it when done.`
    );
  }
  return {
    ...rest,
    source: {
      url,
      characterId: record.uuid,
      sheetName: view.text('character_name') ?? record.name ?? null,
      from,
    },
    index: { version: deps.index.version, source: deps.index.origin },
    portrait: { available: avatar !== null, url: avatar },
    ...(savedTo ? { savedTo } : {}),
    ...(savedRecord ? { savedRecord } : {}),
    next: steps.join(' '),
  };
}
