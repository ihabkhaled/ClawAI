// Never a shell on the upload path (ADR-259). The upload module (the API side), the check module (the worker side)
// and the clamd client must not start a process at all: the scanner is a TCP conversation, and the one tool that
// reads the bytes (ffprobe) goes through the bounded media runner with an argument array. This reads the SOURCE and
// fails on any way to a shell: `shell: true`, `exec`, `execSync`, a string command, `sh -c`, or a scanner binary.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const HIGHLIGHTS = join(__dirname, '..', '..');
const SRC = join(HIGHLIGHTS, '..', '..');

function sourcesIn(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      if (entry !== '__tests__') found.push(...sourcesIn(path));
    } else if (path.endsWith('.ts')) {
      found.push(path);
    }
  }
  return found;
}

/** The code without its comments (a comment may say "no shell"; it must not trip the check). */
function code(path: string): string {
  return readFileSync(path, 'utf8')
    .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
    .replaceAll(/(^|[^:'"`])\/\/[^\n]*/gu, '$1');
}

/** A path with forward slashes on any system. */
const slash = (path: string): string => path.split(sep).join('/');

const UPLOAD_SOURCES = [
  ...sourcesIn(join(HIGHLIGHTS, 'upload')),
  ...sourcesIn(join(HIGHLIGHTS, 'upload-check')),
];

/** Every way to reach a shell, a process or a scanner binary. */
const FORBIDDEN: ReadonlyArray<readonly [string, RegExp]> = [
  ['a child_process import', /child_process/u],
  ['spawn', /\bspawn(Sync|Process)?\s*\(/u],
  ['exec or execSync', /\bexec(Sync)?\s*\(/u],
  ['execFile or fork', /\b(execFile(Sync)?|fork)\s*\(/u],
  ['a shell option', /\bshell\s*:\s*(true|['"`])/u],
  ['sh -c', /\b(sh|bash|zsh|dash|ash)\s+-c\b/u],
  ['cmd /c or powershell', /\bcmd(\.exe)?\s+\/c\b|powershell/iu],
  ['a shell binary path', /\/bin\/(ba)?sh\b/u],
  ['a scanner binary', /\bclam(scan|dscan)\b/u],
  ['a shell helper library', /\b(execa|shelljs|cross-spawn)\b/u],
  ['a runner started here', /runBoundedProcess|spawnProcess/u],
];

describe('the upload and check modules never reach a shell or a process', () => {
  it('reads the source of every file of both modules (and not an empty list)', () => {
    const names = UPLOAD_SOURCES.map((path) => slash(relative(HIGHLIGHTS, path)));
    expect(names.length).toBeGreaterThan(20);
    expect(names).toContain('upload-check/clients/highlight-clamd.client.ts');
    expect(names).toContain('upload-check/services/highlight-upload-check.service.ts');
    expect(names).toContain('upload/services/highlight-upload-route.service.ts');
  });

  it.each(FORBIDDEN)('is free of %s', (_name, pattern) => {
    const hits = UPLOAD_SOURCES.filter((path) => pattern.test(code(path))).map((path) =>
      slash(relative(HIGHLIGHTS, path)),
    );
    expect(hits).toEqual([]);
  });

  it('the API upload module no longer holds the media tool: it cannot run ffprobe on user bytes', () => {
    const offenders = sourcesIn(join(HIGHLIGHTS, 'upload'))
      .filter((path) => /HIGHLIGHT_MEDIA_TOOL_PORT|MediaToolPort|probeFile/u.test(code(path)))
      .map((path) => slash(relative(HIGHLIGHTS, path)));
    expect(offenders).toEqual([]);
  });

  it('the clamd client is a plain TCP client: node:net, an open file, and nothing else to run', () => {
    const client = code(join(HIGHLIGHTS, 'upload-check', 'clients', 'highlight-clamd.client.ts'));
    expect(client).toMatch(/from 'node:net'/u);
    expect(client).toMatch(/zINSTREAM|HIGHLIGHT_CLAMD_INSTREAM_COMMAND/u);
    const imports = [...client.matchAll(/from '(node:[a-z/]+)'/gu)].map((match) => match[1]);
    expect(imports.sort()).toEqual(['node:crypto', 'node:fs', 'node:fs/promises', 'node:net']);
  });
});

describe('the one tool that reads the bytes is the bounded argv runner', () => {
  it('ffprobe runs through runBoundedProcess, whose spawn has shell: false and an argument array', () => {
    const runner = code(
      join(HIGHLIGHTS, 'media', 'services', 'highlight-ffmpeg-runner.service.ts'),
    );
    expect(runner).toMatch(/runBoundedProcess\(binary, request\.args/u);
    const process = code(join(SRC, 'common', 'utilities', 'process.utility.ts'));
    expect(process).toMatch(/spawn\(command, \[\.\.\.args\]/u);
    expect(process).toMatch(/shell:\s*false/u);
    expect(process).not.toMatch(/shell\s*:\s*true/u);
    expect(process).not.toMatch(/\bexec(Sync|File)?\s*\(/u);
  });

  it('every ffprobe input carries the protocol and format whitelists, and nothing else writes -i', () => {
    const args = code(join(HIGHLIGHTS, 'media', 'utilities', 'highlight-ffmpeg-args.utility.ts'));
    const probe = /export function highlightFfprobeArgs[\s\S]*?\n\}/u.exec(args)?.[0] ?? '';
    expect(probe).toContain('...highlightFfmpegInput(path)');
    expect(args.match(/'-i'/gu)?.length).toBe(1);
    const constants = readFileSync(
      join(HIGHLIGHTS, 'media', 'constants', 'highlight-ffmpeg.constants.ts'),
      'utf8',
    );
    expect(constants).toMatch(/HIGHLIGHT_FFMPEG_PROTOCOLS = 'file'/u);
    expect(constants).toMatch(/HIGHLIGHT_FFPROBE_TIMEOUT_MS = 60_000/u);
    expect(constants).toMatch(/HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES = 256 \* 1024/u);
  });
});
