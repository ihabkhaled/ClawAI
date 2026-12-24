import { FileFormat } from '@claw/shared-types';

import { sourceFormat } from '../source-format.utility';

const words = Buffer.from('some words');
const binary = Buffer.from([1, 0, 2, 0]);

describe('sourceFormat', () => {
  it.each<[string, string | null, string, string, Buffer, FileFormat | null]>([
    ['a signature wins over the name', 'image/png', 'a.jpg', 'image/jpeg', binary, FileFormat.PNG],
    ['a name says which text it is', null, 'a.csv', 'text/plain', words, FileFormat.CSV],
    [
      'a type says it when the name does not',
      null,
      'data',
      'application/json',
      words,
      FileFormat.JSON,
    ],
    ['unnamed text is plain text', null, 'notes', 'text/plain', words, FileFormat.TXT],
    ['binary behind a text name is nothing', null, 'a.csv', 'text/csv', binary, null],
    [
      'an unknown binary is nothing',
      'application/x-msdownload',
      'a.txt',
      'text/plain',
      words,
      null,
    ],
    [
      'an old Word file is told by its name',
      'application/x-cfb',
      'a.doc',
      '',
      binary,
      FileFormat.DOC,
    ],
    [
      'an old Office file without a name is nothing',
      'application/x-cfb',
      'a.bin',
      '',
      binary,
      null,
    ],
    ['a packed tar', 'application/gzip', 'a.tar.gz', '', binary, FileFormat.TAR_GZ],
    ['a packed single file', 'application/gzip', 'a.gz', '', binary, FileFormat.GZ],
    ['an audio-only MP4', 'video/mp4', 'a.m4a', 'audio/mp4', binary, FileFormat.M4A],
    [
      'an Opus recording',
      'audio/ogg; codecs=opus',
      'a.opus',
      'audio/opus',
      binary,
      FileFormat.OPUS,
    ],
    ['a Matroska film', 'video/matroska', 'a.mkv', '', binary, FileFormat.MKV],
    ['an AVI clip', 'video/vnd.avi', 'a.avi', 'video/x-msvideo', binary, FileFormat.AVI],
    ['an MPEG program stream', 'video/MP1S', 'a.mpg', 'video/mpeg', binary, FileFormat.MPG],
    ['a DVD style MPEG', 'video/MP2P', 'a.mpeg', 'video/mpeg', binary, FileFormat.MPG],
    ['an MPEG-2 video file', 'video/mpeg', 'a.mpg', 'video/mpeg', binary, FileFormat.MPG],
    ['an MPEG transport stream', 'video/mp2t', 'a.ts', 'video/mp2t', binary, FileFormat.MPG],
    ['an Ogg video', 'video/ogg', 'a.ogv', 'video/ogg', binary, FileFormat.OGV],
    ['a phone clip in 3GP', 'video/3gpp', 'a.3gp', 'video/3gpp', binary, FileFormat.MP4],
    ['a 3G2 clip', 'video/3gpp2', 'a.3g2', 'video/3gpp2', binary, FileFormat.MP4],
    ['a raw AAC file', 'audio/aac', 'a.aac', 'audio/aac', binary, FileFormat.AAC],
    ['an SVG drawing', 'application/xml', 'a.svg', 'image/svg+xml', words, FileFormat.SVG],
  ])('%s', (_label, detected, filename, mimeType, bytes, expected) => {
    expect(sourceFormat(detected, { filename, mimeType, bytes })).toBe(expected);
  });

  it('takes UTF-16 text for text, zero bytes and all', () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('a,b', 'utf16le')]);

    expect(sourceFormat(null, { filename: 'a.csv', mimeType: '', bytes })).toBe(FileFormat.CSV);
  });
});
