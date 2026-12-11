/**
 * Read a Foundry compendium pack (a LevelDB directory) without LevelDB: the sorted tables
 * (*.ldb, blocks optionally snappy-compressed) and the write-ahead log (*.log), in pure
 * JavaScript and read-only. The LOCK file is not taken, so a pack can be read while
 * Foundry has it open; what Foundry has not yet written out is in the log, which is read
 * too. For every key the entry with the highest sequence number wins; deleted keys drop.
 *
 * Only what Foundry's packs use is supported: no compression other than snappy, and the
 * MANIFEST is not read (every table in the directory is read; a table that compaction
 * made obsolete only holds entries with lower sequence numbers, which lose).
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import SnappyJS from 'snappyjs';

interface Entry {
  seq: bigint;
  /** null = deleted. */
  value: Buffer | null;
}

function varint(buf: Buffer, at: number): [number, number] {
  let result = 0;
  let shift = 0;
  let i = at;
  for (;;) {
    if (i >= buf.length) throw new Error('LevelDB: truncated varint');
    const byte = buf[i++];
    result += (byte & 0x7f) * 2 ** shift;
    if (byte < 0x80) return [result, i];
    shift += 7;
  }
}

function readBlock(file: Buffer, offset: number, size: number): Buffer {
  const data = file.subarray(offset, offset + size);
  const type = file[offset + size];
  if (type === 0) return data;
  if (type === 1) return Buffer.from(SnappyJS.uncompress(data));
  throw new Error(`LevelDB: unsupported block compression ${type}`);
}

/** The key/value entries of a table block (prefix-compressed keys, restart array). */
function* blockEntries(block: Buffer): Generator<[Buffer, Buffer]> {
  const restarts = block.readUInt32LE(block.length - 4);
  const end = block.length - 4 - 4 * restarts;
  let key: Buffer = Buffer.alloc(0);
  let i = 0;
  while (i < end) {
    let shared;
    let unshared;
    let valueLength;
    [shared, i] = varint(block, i);
    [unshared, i] = varint(block, i);
    [valueLength, i] = varint(block, i);
    key = Buffer.concat([key.subarray(0, shared), block.subarray(i, i + unshared)]);
    i += unshared;
    yield [key, block.subarray(i, i + valueLength)];
    i += valueLength;
  }
}

function put(into: Map<string, Entry>, key: string, entry: Entry): void {
  const known = into.get(key);
  if (!known || known.seq < entry.seq) into.set(key, entry);
}

/** A sorted table: internal keys are the user key + 8 bytes (sequence << 8 | type). */
export function readTable(file: Buffer, into: Map<string, Entry>): void {
  if (file.length < 48) throw new Error('LevelDB: table too short');
  const footer = file.subarray(file.length - 48);
  let i = 0;
  [, i] = varint(footer, i); // metaindex offset
  [, i] = varint(footer, i); // metaindex size
  const [indexOffset, j] = varint(footer, i);
  const [indexSize] = varint(footer, j);
  for (const [, handle] of blockEntries(readBlock(file, indexOffset, indexSize))) {
    const [offset, k] = varint(handle, 0);
    const [size] = varint(handle, k);
    for (const [internal, value] of blockEntries(readBlock(file, offset, size))) {
      const trailer = internal.readBigUInt64LE(internal.length - 8);
      const key = internal.subarray(0, internal.length - 8).toString('utf8');
      put(into, key, { seq: trailer >> 8n, value: (trailer & 0xffn) === 1n ? value : null });
    }
  }
}

/** The write-ahead log: 32 KiB blocks of (checksum, length, type) records holding batches. */
export function readLog(file: Buffer, into: Map<string, Entry>): void {
  const BLOCK = 32768;
  const records: Buffer[] = [];
  let pending: Buffer[] = [];
  let i = 0;
  while (i + 7 <= file.length) {
    const left = BLOCK - (i % BLOCK);
    if (left < 7) {
      i += left;
      continue;
    }
    const length = file.readUInt16LE(i + 4);
    const type = file[i + 6];
    const data = file.subarray(i + 7, i + 7 + length);
    i += 7 + length;
    if (type === 0) continue; // padding / preallocated
    if (type === 1) records.push(data);
    else if (type === 2) pending = [data];
    else if (type === 3) pending.push(data);
    else if (type === 4) {
      pending.push(data);
      records.push(Buffer.concat(pending));
      pending = [];
    }
  }
  for (const batch of records) {
    let seq = batch.readBigUInt64LE(0);
    const count = batch.readUInt32LE(8);
    let j = 12;
    for (let n = 0; n < count; n++, seq++) {
      const tag = batch[j++];
      let keyLength;
      [keyLength, j] = varint(batch, j);
      const key = batch.subarray(j, j + keyLength).toString('utf8');
      j += keyLength;
      if (tag === 1) {
        let valueLength;
        [valueLength, j] = varint(batch, j);
        put(into, key, { seq, value: batch.subarray(j, j + valueLength) });
        j += valueLength;
      } else {
        put(into, key, { seq, value: null });
      }
    }
  }
}

/** Every live key/value of a LevelDB directory, as text. */
export function readLevelDb(dir: string): Map<string, string> {
  const entries = new Map<string, Entry>();
  const files = readdirSync(dir).sort();
  let any = false;
  for (const name of files) {
    if (name.endsWith('.ldb') || name.endsWith('.sst')) {
      readTable(readFileSync(path.join(dir, name)), entries);
      any = true;
    } else if (name.endsWith('.log') && /^\d+\.log$/.test(name)) {
      readLog(readFileSync(path.join(dir, name)), entries);
      any = true;
    }
  }
  if (!any) throw new Error(`${dir} is not a LevelDB directory (no .ldb or .log files)`);
  const out = new Map<string, string>();
  for (const [key, entry] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (entry.value) out.set(key, entry.value.toString('utf8'));
  }
  return out;
}

/** The documents of a Foundry pack: the top-level "!items!<id>" (or other collection) entries. */
export function readPackDocuments(dir: string): any[] {
  const docs: any[] = [];
  for (const [key, value] of readLevelDb(dir)) {
    if (/^!(items|actors|journal|macros)!/.test(key)) docs.push(JSON.parse(value));
  }
  return docs;
}
