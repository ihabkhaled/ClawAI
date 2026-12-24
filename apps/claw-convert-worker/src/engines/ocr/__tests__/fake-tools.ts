import { writeFile } from 'node:fs/promises';

import type { ExternalTool } from '../../../core/enums/external-tool.enum';
import { ToolStatus } from '../../../core/enums/tool-status.enum';
import type { runTool } from '../../../core/process/run-tool.utility';
import type { ToolResult } from '../../../core/types/process.types';

export type FakeWord = { text: string; left?: number; top?: number; confidence?: number };

export function tsvOf(words: readonly FakeWord[]): string {
  const rows = words.map(
    ({ text, left = 10, top = 10, confidence = 95 }, index) =>
      `5\t1\t1\t1\t1\t${String(index + 1)}\t${String(left)}\t${String(top)}\t${String(text.length * 12)}\t20\t${String(confidence)}\t${text}`,
  );
  return ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num', ...rows].join('\n');
}

export function result(stdout = '', status = ToolStatus.OK, stderr = ''): ToolResult {
  return {
    status,
    exitCode: status === ToolStatus.OK ? 0 : 1,
    stdout: Buffer.from(stdout),
    stderr,
  };
}

export type FakeScript = {
  osd?: string;
  /** Words per `-l` value; `*` is the answer for any other. */
  words?: Record<string, readonly FakeWord[]>;
  pdfinfo?: ToolResult;
  /** Language sets whose pass takes too long. */
  slow?: readonly string[];
  pageText?: string;
};

/** Stands in for tesseract and poppler; records every argument array. */
export function fakeTools(script: FakeScript): { run: typeof runTool; calls: string[][] } {
  const calls: string[][] = [];
  const run = async (tool: ExternalTool, args: readonly string[]): Promise<ToolResult> => {
    calls.push([tool, ...args]);
    if (tool === 'pdfinfo') {
      return script.pdfinfo ?? result('Pages: 2\nPage 1 size: 612 x 792 pts\n');
    }
    if (tool === 'pdfimages') {
      return result('page num\n------\n');
    }
    if (tool === 'pdftotext') {
      return result(script.pageText ?? '');
    }
    if (tool !== 'tesseract') {
      return result();
    }
    const base = args[1] ?? '';
    if (base === 'stdout') {
      return result(script.osd ?? 'Rotate: 0\nScript: Latin\nScript confidence: 5.0\n');
    }
    const language = args[3] ?? '';
    if (script.slow?.includes(language)) {
      return result('', ToolStatus.TIMED_OUT);
    }
    const byLanguage = new Map(Object.entries(script.words ?? {}));
    const words = byLanguage.get(language) ?? byLanguage.get('*') ?? [];
    await writeFile(`${base}.tsv`, tsvOf(words));
    await writeFile(`${base}.txt`, `${words.map((word) => word.text).join(' ')}\n`);
    return result();
  };
  return { run, calls };
}
