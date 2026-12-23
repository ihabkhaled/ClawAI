// Small made-up input files for a first try: node samples.mjs <dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const dir = process.argv[2] ?? 'fstudio-samples';
mkdirSync(dir, { recursive: true });
const write = (name, bytes) => writeFileSync(path.join(dir, name), bytes);

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** A real RGB picture with enough detail that shrinking it shows. */
function png(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * (width * 3 + 1) + 1 + x * 3;
      rows.set([(x * 255) / width, (y * 255) / height, (x ^ y) & 255], at);
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A tone of `seconds`, 16-bit mono. */
function wav(seconds, rate = 16_000) {
  const samples = Buffer.alloc(seconds * rate * 2);
  for (let at = 0; at < seconds * rate; at += 1) {
    samples.writeInt16LE(Math.round(Math.sin((at * 2 * Math.PI * 440) / rate) * 12_000), at * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

write('people.csv', 'name,city,age\nمنى,القاهرة,31\nOmar,Alexandria,27\nLina,Beirut,45\nOmar,Alexandria,27\n');
write('note.md', '# Weekly note\n\nThe team met on **Monday**.\n\n- First task\n- Second task\n\n| Item | Count |\n| --- | --- |\n| Pens | 3 |\n');
write('note.txt', 'The first line.\nسطر ثان بالعربية.\nThe last line.\n');
write('photo.png', png(800, 600));
write('tone.wav', wav(8));
// The standard harmless antivirus test text, put together here so no scanner flags this script.
write('eicar.txt', ['X5O!P%@AP[4', '\\PZX54(P^)7CC)7}$EICAR-STANDARD-', 'ANTIVIRUS-TEST-FILE!$H+H*'].join(''));
process.stdout.write(`${path.resolve(dir)}\n`);
