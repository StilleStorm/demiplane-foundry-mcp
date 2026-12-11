import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import SnappyJS from 'snappyjs';
import { describe, expect, it } from 'vitest';
import { readLevelDb, readPackDocuments } from '../src/sf2e/leveldb.js';

function varint(n: number): Buffer {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}

function internalKey(key: string, seq: number, type: 0 | 1): Buffer {
  const trailer = Buffer.alloc(8);
  trailer.writeBigUInt64LE((BigInt(seq) << 8n) | BigInt(type));
  return Buffer.concat([Buffer.from(key), trailer]);
}

/** A table block, with prefix compression against the previous key and one restart. */
function block(entries: [Buffer, Buffer][]): Buffer {
  const parts: Buffer[] = [];
  let previous: Buffer = Buffer.alloc(0);
  for (const [key, value] of entries) {
    let shared = 0;
    while (shared < key.length && shared < previous.length && key[shared] === previous[shared]) {
      shared++;
    }
    parts.push(varint(shared), varint(key.length - shared), varint(value.length));
    parts.push(key.subarray(shared), value);
    previous = key;
  }
  const restarts = Buffer.alloc(8);
  restarts.writeUInt32LE(0, 0);
  restarts.writeUInt32LE(1, 4);
  return Buffer.concat([...parts, restarts]);
}

/** A sorted table with one data block, snappy-compressed or not. */
function table(entries: [Buffer, Buffer][], compress: boolean): Buffer {
  const data = block(entries);
  const stored = compress ? Buffer.from(SnappyJS.compress(data)) : data;
  const dataBlock = Buffer.concat([stored, Buffer.from([compress ? 1 : 0, 0, 0, 0, 0])]);
  const lastKey = entries[entries.length - 1][0];
  const handle = Buffer.concat([varint(0), varint(stored.length)]);
  const index = block([[lastKey, handle]]);
  const indexOffset = dataBlock.length;
  const indexBlock = Buffer.concat([index, Buffer.from([0, 0, 0, 0, 0])]);
  const footer = Buffer.alloc(48);
  Buffer.concat([varint(0), varint(0), varint(indexOffset), varint(index.length)]).copy(footer);
  footer.writeBigUInt64LE(0xdb4775248b80fb57n, 40);
  return Buffer.concat([dataBlock, indexBlock, footer]);
}

function batch(seq: number, records: [string, string | null][]): Buffer {
  const head = Buffer.alloc(12);
  head.writeBigUInt64LE(BigInt(seq), 0);
  head.writeUInt32LE(records.length, 8);
  const parts: Buffer[] = [head];
  for (const [key, value] of records) {
    parts.push(Buffer.from([value === null ? 0 : 1]), varint(key.length), Buffer.from(key));
    if (value !== null) parts.push(varint(Buffer.byteLength(value)), Buffer.from(value));
  }
  return Buffer.concat(parts);
}

/** A log file; a batch longer than what is left of a 32 KiB block is split FIRST/LAST. */
function log(batches: Buffer[]): Buffer {
  const out: Buffer[] = [];
  let used = 0;
  const record = (type: number, data: Buffer) => {
    const header = Buffer.alloc(7);
    header.writeUInt16LE(data.length, 4);
    header[6] = type;
    out.push(header, data);
    used += 7 + data.length;
  };
  for (const b of batches) {
    const room = 32768 - (used % 32768) - 7;
    if (b.length <= room) record(1, b);
    else {
      record(2, b.subarray(0, room));
      record(4, b.subarray(room));
    }
  }
  return Buffer.concat(out);
}

const doc = (id: string, name: string) =>
  JSON.stringify({ _id: id, name, type: 'feat', system: {} });

describe('readLevelDb', () => {
  it('reads tables and the log, newest sequence wins, deletions drop', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ldb-'));
    writeFileSync(
      path.join(dir, '000005.ldb'),
      table(
        [
          [internalKey('!items!aaa', 1, 1), Buffer.from(doc('aaa', 'Old'))],
          [internalKey('!items!aab', 2, 1), Buffer.from(doc('aab', 'Kept'))],
          [internalKey('!items!ccc', 3, 1), Buffer.from(doc('ccc', 'Deleted later'))],
        ],
        true
      )
    );
    writeFileSync(
      path.join(dir, '000004.ldb'),
      table([[internalKey('!items.effects!aab.e1', 4, 1), Buffer.from('{}')]], false)
    );
    writeFileSync(
      path.join(dir, '000007.log'),
      log([
        batch(10, [
          ['!items!aaa', doc('aaa', 'New')],
          ['!items!ccc', null],
        ]),
        // Longer than a block: written as FIRST + LAST records.
        batch(20, [['!items!big', doc('big', 'x'.repeat(40000))]]),
      ])
    );
    const all = readLevelDb(dir);
    expect([...all.keys()]).toEqual([
      '!items!aaa',
      '!items!aab',
      '!items!big',
      '!items.effects!aab.e1',
    ]);
    const docs = readPackDocuments(dir);
    expect(docs.map(d => d.name.slice(0, 4))).toEqual(['New', 'Kept', 'xxxx']);
  });

  it('refuses a folder without tables or a log', () => {
    expect(() => readLevelDb(mkdtempSync(path.join(tmpdir(), 'ldb-')))).toThrow(/not a LevelDB/);
  });

  const packs = process.env.SF2E_PACKS;
  it.runIf(packs && existsSync(path.join(packs ?? '', 'classes')))(
    'reads a real sf2e pack (SF2E_PACKS)',
    () => {
      const classes = readPackDocuments(path.join(packs!, 'classes'));
      expect(classes.map(c => c.system.slug)).toContain('mystic');
    }
  );
});
