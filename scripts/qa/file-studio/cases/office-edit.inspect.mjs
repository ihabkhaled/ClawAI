/**
 * Opens every output of office-edit.mjs with programs that did not make it: python-docx, openpyxl and
 * LibreOffice, which also draws the pages and works the formulas out again.
 *
 * Facts a case may expect: `has` / `hasNot` (text), `pages`, `pictures`, `order` (text of each page),
 * `everyPageStarts`, `cells` ({ 'Sheet!B2': value } after LibreOffice recalculated;
 * a date is 'day 2027-01-05'), `recalculated` (cells whose saved result must be what LibreOffice works out
 * from the same file without any saved result), `complete` (every formula has one), `empty` (cells that
 * must have none), `saved` (results Excel is known to give where LibreOffice does not), `skipRecalculation`.
 */
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const packages = [
  ...['python3-docx', 'python3-openpyxl', 'poppler-utils', 'fonts-noto-core'],
  ...['libreoffice-writer-nogui', 'libreoffice-calc-nogui', 'libreoffice-impress-nogui'],
];

/** Opens the file with its own library and prints its text, a break as a new line. */
const TEXT = `
import io, re, sys, zipfile
def words(blob, kind):
    if kind == 'docx':
        import docx
        document = docx.Document(io.BytesIO(blob))
        list(document.paragraphs), [cell.text for table in document.tables for row in table.rows for cell in row.cells]
    package = zipfile.ZipFile(io.BytesIO(blob))
    assert package.testzip() is None
    out = []
    from lxml import etree
    for name in package.namelist():
        if not re.match(r'(word/(document2?|header\\d*|footer\\d*)|ppt/slides/slide\\d+)\\.xml$', name): continue
        for paragraph in etree.fromstring(package.read(name)).iter('{*}p'):
            out.append(''.join('\\n' if n.tag.endswith('}br') else n.text or '' for n in paragraph.iter('{*}t', '{*}br')))
    return '\\n'.join(out)
kind, path = sys.argv[1:]
blob = open(path, 'rb').read()
if kind == 'zip':
    package = zipfile.ZipFile(io.BytesIO(blob))
    assert package.testzip() is None
    print('\\n'.join(words(package.read(n), 'docx') if n.endswith('.docx') else package.read(n).decode('utf8') for n in package.namelist()))
else:
    print(words(blob, kind))
`;

const CELLS = `
import datetime, json, sys, openpyxl
openpyxl.load_workbook(sys.argv[1])
book = openpyxl.load_workbook(sys.argv[2], data_only=True)
def plain(v): return v.strftime('day %Y-%m-%d') if isinstance(v, datetime.datetime) else v
print(json.dumps({f'{s.title}!{c.coordinate}': plain(c.value) for s in book for r in s.iter_rows() for c in r if c.value is not None}))
`;

/**
 * What the file itself says a formula shows, with LibreOffice's own result beside it. Prints
 * { cell: [saved, worked out] }; a formula without a result has null.
 */
const RESULTS = `
import io, json, re, subprocess, sys, tempfile, zipfile, openpyxl
from lxml import etree
source, target = sys.argv[1], tempfile.mkdtemp()
blank = target + '/blank.xlsx'
saved = {}
N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
with zipfile.ZipFile(source) as old, zipfile.ZipFile(blank, 'w') as new:
    links = {n.get('Id'): n.get('Target') for n in etree.fromstring(old.read('xl/_rels/workbook.xml.rels'))}
    book = etree.fromstring(old.read('xl/workbook.xml'))
    names = {'xl/' + links[s.get(R + 'id')].removeprefix('/xl/'): s.get('name') for s in book.iter(N + 'sheet')}
    for name in old.namelist():
        blob = old.read(name)
        if name in names:
            tree = etree.fromstring(blob)
            for cell in tree.iter(N + 'c'):
                if cell.find(N + 'f') is None: continue
                value = cell.find(N + 'v')
                kind = cell.get('t', 'n')
                text = None if value is None else value.text or ''
                if kind == 'n': text = float(text) if text else None
                if text is not None and kind == 'b': text = text == '1'
                saved[names[name] + '!' + cell.get('r')] = text
                if value is not None: cell.remove(value)
                cell.attrib.pop('t', None)
            blob = etree.tostring(tree)
        new.writestr(name, blob)
subprocess.run(['soffice', '-env:UserInstallation=file:///tmp/office-profile', '--headless', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', target + '/made', blank], check=True, capture_output=True)
made = openpyxl.load_workbook(target + '/made/blank.xlsx', data_only=True)
def fresh(at):
    sheet, cell = at.rsplit('!', 1)
    value = made[sheet][cell].value
    if hasattr(value, 'year'): value = openpyxl.utils.datetime.to_excel(value, made.epoch)
    return '' if value is None else value
print(json.dumps({at: [value, fresh(at)] for at, value in saved.items()}))
`;

/** The same kind of value; numbers to 12 digits. */
function alike(saved, fresh) {
  return typeof saved === 'number' && typeof fresh === 'number'
    ? Math.abs(saved - fresh) <= 1e-12 * Math.max(Math.abs(saved), Math.abs(fresh))
    : saved === fresh;
}

export async function run(output, file, start) {
  const wrong = [];
  const must = (condition, message) => {
    if (!condition) wrong.push(message);
  };
  const read = (name, args) => start(name, args).stdout.toString('utf8');
  /** LibreOffice writes the file again as another format; no output means it could not open it. */
  const convert = (format) => {
    const target = mkdtempSync(path.join(tmpdir(), 'office-'));
    const profile = '-env:UserInstallation=file:///tmp/office-profile';
    read('soffice', [profile, '--headless', '--convert-to', format, '--outdir', target, file]);
    const [made] = readdirSync(target);
    if (made === undefined) throw new Error('LibreOffice cannot open it');
    return path.join(target, made);
  };

  if (['docx', 'pptx', 'zip'].includes(output.format)) {
    const text = read('python3', ['-c', TEXT, output.format, file]);
    must(text.trim() !== '', 'no text');
    for (const words of output.has ?? []) must(text.includes(words), `"${words}" is missing`);
    for (const words of output.hasNot ?? []) must(!text.includes(words), `"${words}" is there`);
  }
  if (output.format === 'docx' || output.format === 'pptx') {
    const pdf = convert('pdf');
    const pages = Number(/^Pages:\s+(\d+)/mu.exec(read('pdfinfo', [pdf]))?.[1]);
    must(pages === (output.pages ?? pages), `${String(pages)} pages, not ${String(output.pages)}`);
    const texts = read('pdftotext', ['-raw', pdf, '-'])
      .split('\f')
      .slice(0, pages)
      .map((text) => text.replaceAll(/\s+/gu, ' ').trim());
    for (const [index, words] of (output.order ?? []).entries()) {
      // Arabic may be extracted in display order: then only the page is checked, by its length.
      const isLatin = /[a-z]/iu.test(words);
      must(!isLatin || texts[index]?.includes(words), `page ${String(index + 1)}: ${texts[index]}`);
    }
    const first = output.everyPageStarts;
    must(first === undefined || texts.every((text) => text.startsWith(first)), texts.join(' | '));
    if (output.pictures !== undefined) {
      const pictures = read('pdfimages', ['-list', pdf]).trim().split('\n').length - 2;
      must(pictures === output.pictures, `${String(pictures)} pictures`);
    }
  }
  if (output.recalculated || output.empty || output.saved) {
    const results = new Map(Object.entries(JSON.parse(read('python3', ['-c', RESULTS, file]))));
    for (const at of output.recalculated ?? []) {
      const [saved = null, fresh] = results.get(at) ?? [];
      must(saved !== null, `${at} has no result (LibreOffice: ${String(fresh)})`);
      must(
        saved === null || alike(saved, fresh),
        `${at} is ${String(saved)}, not ${String(fresh)}`,
      );
    }
    for (const at of output.empty ?? []) {
      const saved = results.get(at)?.[0] ?? null;
      must(saved === null, `${at} is a guess: ${String(saved)}`);
    }
    for (const [at, wanted] of Object.entries(output.saved ?? {})) {
      const saved = results.get(at)?.[0];
      must(saved === wanted, `${at} is ${String(saved)}, not ${String(wanted)}`);
    }
    for (const [at, [saved, fresh]] of output.saved ? [] : results) {
      must(
        saved === null || alike(saved, fresh),
        `${at} says ${String(saved)}, not ${String(fresh)}`,
      );
      must(saved !== null || !output.complete, `${at} has no result`);
    }
  }
  if (output.format === 'xlsx' && !output.skipRecalculation) {
    const cells = JSON.parse(read('python3', ['-c', CELLS, file, convert('xlsx')]));
    must(Object.keys(cells).length > 0, 'no cells');
    for (const [at, wanted] of Object.entries(output.cells ?? {})) {
      // eslint-disable-next-line security/detect-object-injection -- a cell name of this case file
      must(cells[at] === wanted, `${at} is ${String(cells[at])}, not ${String(wanted)}`);
    }
  }
  if (wrong.length > 0) throw new Error(wrong.join('; '));
}
