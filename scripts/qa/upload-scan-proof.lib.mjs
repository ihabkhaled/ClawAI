// Pure helpers of scripts/qa/upload-scan-proof.mjs: no network, no Docker, no file system, so a node --test can
// prove them (tools/__tests__/upload-scan-proof.test.mjs). Nothing here is a secret or real malware.
//
// The EICAR test string is the harmless industry-standard antivirus test file. It is assembled at run time from two
// halves, with the one backslash made from its character code, so no source file, diff or chat transcript carries the
// contiguous string and an antivirus on a developer machine has nothing to quarantine.
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const BACKSLASH = String.fromCharCode(92);

/** The two halves. Neither is the test string on its own. */
export const EICAR_HALVES = Object.freeze([
  `X5O!P%@AP[4${BACKSLASH}PZX54(P^)7CC)7}$EICAR`,
  '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
]);
export const EICAR_BYTES = 68;
/** MD5 of the 68-byte EICAR file, the value ClamAV's own whole-file signature carries (public, not a secret). */
export const EICAR_MD5 = '44d88612fea8a8f36de82e1278abb02f';

export function eicar() {
  return Buffer.from(EICAR_HALVES.join(''), 'latin1');
}

export function md5(buffer) {
  return createHash('md5').update(buffer).digest('hex');
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// ClamAV matches EICAR only when it is the WHOLE file (or a whole archive member): its signature is a hash. So
// EICAR cannot ride inside a WAV, an MP4 or a PNG. For those shapes the proof can install ONE harmless marker
// signature into the LOCAL dev clamd (`--test-signature`) and embed the marker instead.
export const MARKER_HALVES = Object.freeze(['CLAW-UPLOAD-SCAN-', 'PROOF-MARKER-NOT-MALWARE-7d2f']);
export const MARKER_SIGNATURE_NAME = 'Claw.Test.UploadScanProof';
export const MARKER_DATABASE_FILE = 'claw-upload-scan-proof.ndb';

export function marker() {
  return Buffer.from(MARKER_HALVES.join(''), 'latin1');
}

/** One ClamAV `.ndb` line: Name:TargetType(0 = any file):Offset(* = anywhere):HexSignature. */
export function markerSignatureLine() {
  return `${MARKER_SIGNATURE_NAME}:0:*:${marker().toString('hex')}\n`;
}

// ---------------------------------------------------------------------------------------------------------------
// Safety: this script never touches anything that is not the developer's own machine.
// ---------------------------------------------------------------------------------------------------------------

export const LOCAL_HOSTNAMES = Object.freeze(['localhost', '127.0.0.1', '[::1]', 'claw.local']);

export class UnsafeTargetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsafeTargetError';
  }
}

/** Returns the parsed URL, or throws when the host is not localhost, 127.0.0.1, [::1] or claw.local. */
export function assertLocalBase(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new UnsafeTargetError('The base URL is not a URL; refusing to run.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeTargetError('The base URL must be http or https; refusing to run.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new UnsafeTargetError('The base URL must not carry credentials; refusing to run.');
  }
  if (!LOCAL_HOSTNAMES.includes(url.hostname.toLowerCase())) {
    throw new UnsafeTargetError(
      'This proof only runs against the local dev stack (localhost, 127.0.0.1, [::1] or claw.local). It never touches production.',
    );
  }
  return url;
}

// ---------------------------------------------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------------------------------------------

export const DEFAULT_BASE = 'https://claw.local/api/v1';

export function parseArgs(argv) {
  const options = {
    base: DEFAULT_BASE,
    dryRun: false,
    outage: true,
    testSignature: false,
    internal: false,
    strict: false,
    only: null,
    clamavContainer: 'claw-clamav',
    highlightClamavContainer: 'claw-highlight-clamav',
    clamd: '127.0.0.1:3310',
    fileServiceDirect: 'https://127.0.0.1:4006',
    help: false,
    unknown: [],
  };
  for (const arg of argv) {
    const [key, ...rest] = arg.split('=');
    const value = rest.join('=');
    switch (key) {
      case '--base':
        options.base = value;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--no-outage':
        options.outage = false;
        break;
      case '--test-signature':
        options.testSignature = true;
        break;
      case '--internal':
        options.internal = true;
        break;
      case '--strict':
        options.strict = true;
        break;
      case '--only':
        options.only = value.split(',').filter((part) => part !== '');
        break;
      case '--clamav-container':
        options.clamavContainer = value;
        break;
      case '--highlight-clamav-container':
        options.highlightClamavContainer = value;
        break;
      case '--clamd':
        options.clamd = value;
        break;
      case '--file-service-direct':
        options.fileServiceDirect = value;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        options.unknown.push(arg);
    }
  }
  return options;
}

/** `host:port` -> { host, port }; throws on anything but a local host and a valid port. */
export function parseLocalEndpoint(value) {
  const match = /^(.+):(\d{1,5})$/u.exec(value);
  if (match === null) throw new UnsafeTargetError(`"${value}" is not host:port.`);
  const host = match[1];
  const port = Number(match[2]);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host) || port < 1 || port > 65_535) {
    throw new UnsafeTargetError('The ClamAV endpoint must be a local host:port.');
  }
  return { host: host === '[::1]' ? '::1' : host, port };
}

// ---------------------------------------------------------------------------------------------------------------
// Payload builders (all in memory)
// ---------------------------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) === 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xff_ff_ff_ff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** A .zip with stored (uncompressed) entries: `[{ name, data }]`. ClamAV opens it and scans every member. */
export function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x08_00, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localBytes = Buffer.concat([local, name, data]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02_01_4b_50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x08_00, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((0o100_644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(localBytes);
    centrals.push(Buffer.concat([central, name]));
    offset += localBytes.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

/** PCM16 mono 16 kHz WAV of `seconds` of silence (what the Live capture route accepts: 1 to 8 s). */
export function buildWav(seconds = 1, payload = Buffer.alloc(0)) {
  const dataBytes = 32_000 * seconds;
  if (payload.length > dataBytes) throw new RangeError('The payload does not fit in the audio.');
  const data = Buffer.concat([payload, Buffer.alloc(dataBytes - payload.length)]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(32_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** A valid 1x1 PNG, optionally followed by `trailer` bytes (a PNG reader ignores them after IEND). */
export function buildPng(trailer = Buffer.alloc(0)) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 255, 255]))),
    pngChunk('IEND', Buffer.alloc(0)),
    trailer,
  ]);
}

/** An MP4-looking file: a 24-byte `ftyp` box, then `payload`. It is not a playable video, which is the point. */
export function buildMp4Like(payload = Buffer.alloc(64)) {
  const box = Buffer.alloc(24);
  box.writeUInt32BE(24, 0);
  box.write('ftypisom', 4, 'ascii');
  box.writeUInt32BE(0x02_00, 12);
  box.write('isom', 16, 'ascii');
  box.write('mp41', 20, 'ascii');
  return Buffer.concat([box, payload]);
}

/** A minimal RTF document: the one document type extract-text reads without a heavy parser. */
export function buildRtf(text) {
  return Buffer.from(`{${BACKSLASH}rtf1${BACKSLASH}ansi ${text}${BACKSLASH}par}`, 'latin1');
}

/** A minimal, valid .docx (a zip of three parts) whose body is `text`. */
export function buildDocx(text, extraEntries = []) {
  const ns = 'http://schemas.openxmlformats.org/';
  return buildZip([
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    },
    {
      name: 'word/document.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${ns}wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    },
    ...extraEntries,
  ]);
}

/** A tiny, valid plugin archive (manifest and one skill) that the import preview accepts. */
export function buildPluginZip(extraEntries = []) {
  return buildZip([
    {
      name: '.claude-plugin/plugin.json',
      data: JSON.stringify({
        name: 'qa-upload-scan-proof',
        version: '1.0.0',
        description: 'Throw-away plugin used by the upload scan proof.',
      }),
    },
    {
      name: 'skills/proof/SKILL.md',
      data: '---\nname: proof\ndescription: Says hello for the upload scan proof.\n---\n\n# proof\n\nSay hello.\n',
    },
    ...extraEntries,
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// Reading answers and judging them
// ---------------------------------------------------------------------------------------------------------------

/** The stable error code of a JSON error body, whichever service wrote it (`code` or `errorCode`). */
export function errorCodeOf(body) {
  if (body === null || typeof body !== 'object') return '';
  const candidate = body.code ?? body.errorCode ?? body.error?.code ?? '';
  return typeof candidate === 'string' ? candidate : '';
}

export function messageOf(body) {
  if (body === null || typeof body !== 'object') return '';
  const candidate = body.message ?? body.error?.message ?? '';
  return typeof candidate === 'string' ? candidate : JSON.stringify(candidate);
}

/** A refusal that is a verdict on the bytes: FILE_SECURITY_CHECK_FAILED, ..._SCAN_REJECTED, ..._INFECTED. */
export const SECURITY_REFUSAL = /INFECT|VIRUS|MALWARE|SECURITY|SCAN_REJECTED|ANTIVIRUS/iu;
/** A refusal that is "the scanner cannot answer": ANTIVIRUS_UNAVAILABLE, HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE. */
export const SCANNER_UNAVAILABLE = /ANTIVIRUS_UNAVAILABLE|SCAN_UNAVAILABLE|SCANNER_UNAVAILABLE/iu;

export const VERDICT = Object.freeze({ PASS: 'PASS', FAIL: 'FAIL', SKIPPED: 'SKIPPED' });

/** Tallies results and decides the exit code: a FAIL always fails; SKIPPED fails only with `strict`. */
export function summarize(results, strict = false) {
  const count = (verdict) => results.filter((result) => result.verdict === verdict).length;
  const pass = count(VERDICT.PASS);
  const fail = count(VERDICT.FAIL);
  const skipped = count(VERDICT.SKIPPED);
  const exitCode = fail > 0 || (strict && skipped > 0) ? 1 : 0;
  const line =
    `${String(pass)} PASS, ${String(fail)} FAIL, ${String(skipped)} SKIPPED` +
    (skipped > 0 ? ' (SKIPPED is not PASS: those entry points are NOT proven by this run)' : '');
  return { pass, fail, skipped, exitCode, line };
}
