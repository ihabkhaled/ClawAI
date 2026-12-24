import { readFile } from 'node:fs/promises';
import { crc32, gzipSync } from 'node:zlib';

import { archiveSettings, settingValues } from '@claw/shared-convert';
import {
  FileEngineId,
  type FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobResult,
  type FileOp,
} from '@claw/shared-types';
import tar, { type Header } from 'tar-stream';
import yauzl from 'yauzl';

import { testJob } from '../../../core/testing/job.fixture';
import { createArchiveEngine } from '../archive.engine';
import type { ArchiveSettingValues } from '../archive.types';

export type RawZipEntry = {
  name: string | Buffer;
  content?: string | Buffer;
  /** Unix mode, e.g. 0o120777 for a symlink. */
  mode?: number;
  flags?: number;
  /** The raw compression method; the bytes are stored as they are. */
  method?: number;
  /** A CRC32 that does not match the bytes, as in a damaged file. */
  crc?: number;
};

/** A stored (uncompressed) ZIP written byte by byte, so hostile names and flags can be made. */
export function rawZip(entries: readonly RawZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const plain = Buffer.from(entry.content ?? '');
    // An encrypted entry carries a 12 byte header before its data.
    const locked = ((entry.flags ?? 0) & 1) === 1;
    const data = locked ? Buffer.concat([Buffer.alloc(12, 1), plain]) : plain;
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(entry.flags ?? 0, 2);
    fields.writeUInt16LE(entry.method ?? 0, 4);
    fields.writeUInt32LE(entry.crc ?? crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(plain.length, 18);
    fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), fields, name, data]);
    const central = Buffer.alloc(46);
    central.write('504b0102', 0, 'hex');
    central.writeUInt16LE(0x0314, 4);
    fields.copy(central, 6, 0, 26);
    central.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write('504b0506', 0, 'hex');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export async function makeTar(
  entries: readonly {
    name: string;
    content?: string;
    type?: Header['type'];
    linkname?: string;
  }[],
): Promise<Buffer> {
  const pack = tar.pack();
  for (const { name, content = '', type = 'file', linkname } of entries) {
    const header = { name, type, ...(linkname && { linkname }) };
    pack.entry(header, type === 'file' ? String(content) : '');
  }
  pack.finalize();
  const chunks: Buffer[] = [];
  for await (const chunk of pack as unknown as AsyncIterable<Buffer>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function makeTarGz(entries: Parameters<typeof makeTar>[0]): Promise<Buffer> {
  return gzipSync(await makeTar(entries));
}

export type RunOptions = {
  inputs: readonly { format: FileFormat; content: Buffer | string; name?: string }[];
  outputFormat: FileFormat;
  ops?: readonly FileOp[];
  limits?: Partial<FileJob['limits']>;
  settings?: Partial<ArchiveSettingValues>;
  signal?: AbortSignal;
  secrets?: Readonly<Record<string, string>>;
};

export async function runArchive(
  options: RunOptions,
): Promise<{ result: FileJobResult; job: FileJob; dispose: () => Promise<void> }> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.ARCHIVE,
    inputs: options.inputs,
    outputFormat: options.outputFormat,
    ...(options.ops && { ops: options.ops }),
  });
  const named: FileJob = {
    ...job,
    signal: options.signal ?? job.signal,
    ...(options.secrets && { secrets: new Map(Object.entries(options.secrets)) }),
    limits: { ...job.limits, ...options.limits },
    inputs: job.inputs.map((input, index): FileJobInput => {
      const name = options.inputs.at(index)?.name;
      return name === undefined ? input : { ...input, name };
    }),
  };
  const engine = createArchiveEngine({ ...settingValues(archiveSettings), ...options.settings });
  return { result: await engine.run(named), job: named, dispose };
}

/** Name to text of a ZIP on disk, read with a plain yauzl pass. */
export async function unzipped(file: string): Promise<Record<string, string>> {
  const buffer = await readFile(file);
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) {
        reject(error ?? new Error('no zip'));
        return;
      }
      const found = new Map<string, string>();
      zip.on('entry', (entry: yauzl.Entry) => {
        zip.openReadStream(entry, (openError, stream) => {
          if (openError || !stream) {
            reject(openError ?? new Error('no stream'));
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            found.set(entry.fileName, Buffer.concat(chunks).toString('utf8'));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => {
        resolve(Object.fromEntries(found));
      });
      zip.readEntry();
    });
  });
}
