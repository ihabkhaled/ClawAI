import { crc32 } from 'node:zlib';

export type RarFixtureEntry = {
  name: string;
  content?: string;
  /** A CRC32 that does not match the bytes, as in a damaged file. */
  crc?: number;
  locked?: boolean;
  /** The file goes on in the next volume. */
  goesOn?: boolean;
  folder?: boolean;
  /** RAR 5: "the same as this file" (WinRAR stores equal files once), with no bytes of its own. */
  copyOf?: string;
  /** RAR 5: a Windows link to this place. */
  linkTo?: string;
};

function u32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
}

/** One block of a RAR 5: its CRC, its size and its body. Every number here fits seven bits. */
export function rar5Block(...body: readonly (number | Buffer)[]): Buffer {
  const bytes = Buffer.concat(
    body.map((part) => (typeof part === 'number' ? Buffer.from([part]) : part)),
  );
  const sized = Buffer.concat([Buffer.from([bytes.length]), bytes]);
  return Buffer.concat([u32(crc32(sized)), sized]);
}

export const RAR5_HEAD = Buffer.concat([
  Buffer.from('526172211a070100', 'hex'),
  rar5Block(1, 0, 0),
]);

/** The extra records: 1 says the file is encrypted, 5 that it is a link (2) or a copy (5). */
function extraOf({ locked, copyOf, linkTo }: RarFixtureEntry): Buffer {
  const target = Buffer.from(copyOf ?? linkTo ?? '');
  const redirection = [5, copyOf === undefined ? 2 : 5, 0, target.length];
  return Buffer.concat([
    Buffer.from(locked === true ? [1, 1] : []),
    ...(target.length > 0
      ? [Buffer.from([redirection.length + target.length, ...redirection]), target]
      : []),
  ]);
}

/** A RAR 5 of stored files, written byte by byte: no free program makes one. */
export function rar5(entries: readonly RarFixtureEntry[]): Buffer {
  const files = entries.map((entry) => {
    const data = Buffer.from(entry.content ?? '');
    const name = Buffer.from(entry.name);
    const extra = extraOf(entry);
    const flags = 2 + (extra.length > 0 ? 1 : 0) + (entry.goesOn === true ? 0x10 : 0);
    return Buffer.concat([
      rar5Block(
        2,
        flags,
        ...(extra.length > 0 ? [extra.length] : []),
        ...[data.length, entry.folder === true ? 5 : 4, data.length, 0],
        ...[u32(entry.crc ?? crc32(data)), 0, 1, name.length, name, extra],
      ),
      data,
    ]);
  });
  return Buffer.concat([RAR5_HEAD, ...files, rar5Block(5, 0, 0)]);
}

function rar4Block(type: number, flags: number, body: Buffer): Buffer {
  const bytes = Buffer.alloc(7);
  bytes.writeUInt8(type, 2);
  bytes.writeUInt16LE(flags, 3);
  bytes.writeUInt16LE(body.length + 7, 5);
  return Buffer.concat([bytes, body]);
}

/** A RAR 4 of stored files; `mainFlags` 0x80 says that the list itself is encrypted. */
export function rar4(entries: readonly RarFixtureEntry[], mainFlags = 0): Buffer {
  const files = entries.map((entry) => {
    const data = Buffer.from(entry.content ?? '');
    const name = Buffer.from(entry.name);
    const body = Buffer.alloc(25);
    body.writeUInt32LE(data.length, 0);
    body.writeUInt32LE(data.length, 4);
    body.writeUInt32LE(entry.crc ?? crc32(data), 9);
    body.writeUInt8(0x30, 18);
    body.writeUInt16LE(name.length, 19);
    const flags =
      0x8000 +
      (entry.locked === true ? 4 : 0) +
      (entry.goesOn === true ? 2 : 0) +
      (entry.folder === true ? 0xe0 : 0);
    return Buffer.concat([rar4Block(0x74, flags, Buffer.concat([body, name])), data]);
  });
  return Buffer.concat([
    Buffer.from('526172211a0700', 'hex'),
    rar4Block(0x73, mainFlags, Buffer.alloc(6)),
    ...files,
    rar4Block(0x7b, 0x4000, Buffer.alloc(0)),
  ]);
}
