/** Opens the outputs of pdf.mjs with MuPDF, openpyxl and python-docx: programs the worker never uses. */
import { spawnSync } from 'node:child_process';

export const packages = ['mupdf-tools', 'python3-openpyxl', 'python3-docx'];

const SHEET = `
import json, sys, openpyxl
book = openpyxl.load_workbook(sys.argv[1])
rows = lambda sheet: [list(row) for row in sheet.iter_rows(values_only=True)]
print(json.dumps({'cells': rows(book.worksheets[0]), 'doubtful': rows(book['OCR']) if 'OCR' in book else []}))
`;
const DOCX = `
import json, sys, docx
from docx.oxml.ns import qn
paragraphs = docx.Document(sys.argv[1]).paragraphs
turned = [p._p.pPr is not None and p._p.pPr.find(qn('w:bidi')) is not None for p in paragraphs]
print(json.dumps({'text': '\\n'.join(p.text for p in paragraphs), 'rightToLeft': any(turned)}))
`;
const plain = (text) => text.normalize('NFKC').replaceAll(/\s+/gu, ' ');

function python(code, file) {
  const done = spawnSync('python3', ['-I', '-c', code, file], { encoding: 'utf8' });
  if (done.status !== 0) throw new Error(done.stderr.slice(-300));
  return JSON.parse(done.stdout);
}

function same(what, got, want) {
  const [left, right] = [JSON.stringify(got), JSON.stringify(want)];
  if (want !== undefined && left !== right) throw new Error(`${what}: got ${left}, want ${right}`);
}

/** `allowed` cells may be wrong, and only where the workbook lists them as doubtful itself. */
function lookAtSheet(file, want, allowed = 0) {
  const { cells, doubtful } = python(SHEET, file);
  const listed = new Set(doubtful.map(([where]) => where));
  let excused = 0;
  const seen = cells.map((row, line) =>
    row.map((cell, column) => {
      const right = want[line]?.[column];
      const isExcused =
        cell !== right && listed.has(`${String.fromCharCode(65 + column)}${line + 1}`);
      if (isExcused) excused += 1;
      return isExcused ? right : cell;
    }),
  );
  same('sheet', excused <= allowed ? seen : cells, want);
}

function lookAtPdf(output, file, exec) {
  const key = output.password === undefined ? [] : ['-p', output.password];
  if (key.length > 0 && spawnSync('mutool', ['draw', '-F', 'txt', file]).status === 0) {
    throw new Error('opens without the password');
  }
  const text = plain(exec('mutool', ['draw', '-q', ...key, '-F', 'txt', file]).stdout.toString());
  for (const word of output.words ?? []) {
    if (!text.includes(plain(word))) throw new Error(`no "${word}" in "${text.slice(0, 200)}"`);
  }
  for (const word of output.without ?? []) {
    if (text.includes(word)) throw new Error(`still has "${word}"`);
  }
  const boxes = exec('mutool', ['pages', ...key, file]).stdout.toString();
  const sizes = [...boxes.matchAll(/<MediaBox l="(\S+)" b="(\S+)" r="(\S+)" t="(\S+)"/gu)]
    .map((match) => match.slice(1).map(Number))
    .map(([l, b, r, t]) => `${String(Math.round(r - l))}x${String(Math.round(t - b))}`);
  same('pages', sizes.length, output.pages);
  same('page sizes', sizes, output.sizes);
  if (output.drawn !== undefined) {
    const { stdout } = exec('mutool', [
      'draw',
      '-q',
      '-r',
      '72',
      '-F',
      'ppm',
      '-o',
      '-',
      file,
      '1',
    ]);
    const [, width, height] = stdout.subarray(0, 40).toString('latin1').split(/\s+/u);
    same('drawn size', `${width}x${height}`, output.drawn);
  }
}

export async function run(output, file, exec) {
  if (output.format === 'pdf') lookAtPdf(output, file, exec);
  if (output.sheet !== undefined) lookAtSheet(file, output.sheet, output.doubtful);
  if (output.docx !== undefined) {
    const { text, rightToLeft } = python(DOCX, file);
    for (const word of output.docx) {
      if (!text.includes(word)) throw new Error(`no "${word}" in "${text}"`);
    }
    same('right to left', rightToLeft, output.rightToLeft);
  }
}
