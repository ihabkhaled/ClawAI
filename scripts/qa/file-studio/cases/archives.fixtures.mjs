/** Archives written byte by byte, for what no program here can or will make (see archives.mjs). */
import { crc32 } from 'node:zlib';

/**
 * A stored ZIP. An entry may lie: `name` as bytes in an old code page, `declared` size, `crc`,
 * `mode` (Unix), `method` and `flags` are written as given.
 */
export function rawZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = Buffer.from(entry.content ?? '');
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(entry.flags ?? 0, 2);
    fields.writeUInt16LE(entry.method ?? 0, 4);
    fields.writeUInt32LE(entry.crc ?? crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(entry.declared ?? data.length, 18);
    fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), fields, name, data]);
    const central = Buffer.alloc(46);
    central.write('504b0102', 0, 'hex');
    central.writeUInt16LE(entry.madeBy ?? 0x0314, 4);
    fields.copy(central, 6);
    central.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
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

/** One tar header and its data; `type` is the raw type flag, `magic` empty for a 1979 tar. */
export function rawTar(entries, magic = 'ustar\x0000') {
  const blocks = entries.flatMap(({ name, content = '', type = '0', link = '' }) => {
    const data = Buffer.from(content);
    const head = Buffer.alloc(512);
    head.write(name, 0, 'utf8');
    head.write('0000644\0' + '0000000\0' + '0000000\0', 100);
    head.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
    head.write('00000000000\0', 136);
    head.write('        ', 148);
    head.write(type, 156);
    head.write(link, 157);
    head.write(magic, 257, 'latin1');
    const sum = head.reduce((total, byte) => total + byte, 0);
    head.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return [head, data, Buffer.alloc((512 - (data.length % 512)) % 512)];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

function vint(value) {
  const bytes = [];
  let rest = value;
  do {
    bytes.push((rest % 128) + (rest >= 128 ? 128 : 0));
    rest = Math.floor(rest / 128);
  } while (rest > 0);
  return Buffer.from(bytes);
}

const u32 = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
};

function rar5Block(body) {
  const sized = Buffer.concat([vint(body.length), body]);
  return Buffer.concat([u32(crc32(sized)), sized]);
}

/** A RAR 5 archive with stored files. No program writes RAR for free, so it is written here. */
export function rar5(entries) {
  const files = entries.flatMap(({ name, content = '', crc, link, copyOf, locked, goesOn }) => {
    const data = Buffer.from(content);
    const bytes = Buffer.from(name);
    // Extra record 5 is a redirection: kind 1 is a Unix link, kind 5 "the same as this file".
    // Record 1 is encryption.
    const target = Buffer.from(link ?? copyOf ?? '');
    const kind = vint(link === undefined ? 5 : 1);
    const redirection = Buffer.concat([vint(5), kind, vint(0), vint(target.length), target]);
    const cipher = Buffer.concat([
      vint(1),
      vint(0),
      vint(0),
      Buffer.from([15]),
      Buffer.alloc(32, 7),
    ]);
    const record = (target.length > 0 && redirection) || (locked && cipher) || null;
    const extra = record ? Buffer.concat([vint(record.length), record]) : Buffer.alloc(0);
    const head = Buffer.concat([
      ...[
        vint(2),
        vint((record ? 3 : 2) + (goesOn ? 0x10 : 0)),
        ...(record ? [vint(extra.length)] : []),
      ],
      ...[vint(data.length), vint(4), vint(data.length), vint(0o100644)],
      ...[u32(crc ?? crc32(data)), vint(0), vint(1), vint(bytes.length), bytes, extra],
    ]);
    return [rar5Block(head), data];
  });
  const start = Buffer.concat([
    Buffer.from('526172211a070100', 'hex'),
    rar5Block(Buffer.from([1, 0, 0])),
  ]);
  return Buffer.concat([start, ...files, rar5Block(Buffer.from([5, 0, 0]))]);
}

/** A RAR 5 archive whose file list itself is encrypted (header type 4); nothing after it matters. */
export function lockedRar5() {
  const crypt = Buffer.concat([
    vint(4),
    vint(0),
    vint(0),
    vint(0),
    Buffer.from([15]),
    Buffer.alloc(16, 7),
  ]);
  return Buffer.concat([
    Buffer.from('526172211a070100', 'hex'),
    rar5Block(crypt),
    Buffer.alloc(64, 9),
  ]);
}

function rar4Block(type, flags, body) {
  const head = Buffer.alloc(5);
  head.writeUInt8(type, 0);
  head.writeUInt16LE(flags, 1);
  head.writeUInt16LE(body.length + 7, 3);
  const rest = Buffer.concat([head, body]);
  const crc = Buffer.alloc(2);
  crc.writeUInt16LE(crc32(rest) & 0xffff);
  return Buffer.concat([crc, rest]);
}

/** A RAR 4 archive with stored files (method 0x30); `flags` 4 marks a file as encrypted. */
export function rar4(entries) {
  const files = entries.flatMap(({ name, content = '', crc, goesOn, flags = goesOn ? 2 : 0 }) => {
    const data = Buffer.from(content);
    const bytes = Buffer.from(name);
    const body = Buffer.alloc(25);
    body.writeUInt32LE(data.length, 0);
    body.writeUInt32LE(data.length, 4);
    body.writeUInt8(3, 8);
    body.writeUInt32LE(crc ?? crc32(data), 9);
    body.writeUInt32LE(0x5a21_0000, 13);
    body.writeUInt8(29, 17);
    body.writeUInt8(0x30, 18);
    body.writeUInt16LE(bytes.length, 19);
    body.writeUInt32LE(0o100644, 21);
    return [rar4Block(0x74, 0x8000 | flags, Buffer.concat([body, bytes])), data];
  });
  return Buffer.concat([
    Buffer.from('526172211a0700', 'hex'),
    rar4Block(0x73, 0, Buffer.alloc(6)),
    ...files,
    rar4Block(0x7b, 0x4000, Buffer.alloc(0)),
  ]);
}
