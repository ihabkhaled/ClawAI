/**
 * Files for the office-edit cases, made here and not by the engine: `docx`, `pptxgenjs` and hand-written
 * parts for what those cannot write (text boxes with their fallback, stored totals, tables, protection).
 */
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Styles: 1 bold, 2 `yyyy-mm-dd`, 3 `#,##0.00` on yellow. */
const STYLES = `${HEAD}<styleSheet xmlns="${S}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** `[id, type, target, mode?]` each. */
function rels(list) {
  const lines = list.map(([id, type, target, mode]) => {
    const outside = mode === undefined ? '' : ` TargetMode="${mode}"`;
    return `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"${outside}/>`;
  });
  return `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${lines.join('')}</Relationships>`;
}

/** `cell('B2', 5)`, `cell('C1', 'Name', 1)`, `cell('B9', 15, 0, 'SUM(B2:B8)')`. */
export function cell(at, value, style = 0, formula = undefined) {
  const look = style === 0 ? '' : ` s="${String(style)}"`;
  if (formula !== undefined) {
    const type = typeof value === 'string' ? ' t="str"' : '';
    return `<c r="${at}"${look}${type}><f>${formula}</f><v>${String(value)}</v></c>`;
  }
  return typeof value === 'string'
    ? `<c r="${at}"${look} t="inlineStr"><is><t>${value}</t></is></c>`
    : `<c r="${at}"${look}><v>${String(value)}</v></c>`;
}

export const row = (index, ...cells) => `<row r="${String(index)}">${cells.join('')}</row>`;

/** A floating text box as Word writes it: the shape, and the old drawing for older programs. */
function textBox(text) {
  const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';
  const shape = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
  const inside = `<w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent>`;
  const choice = `<w:drawing><wp:inline xmlns:wp="${drawing}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2400000" cy="600000"/><wp:docPr id="77" name="Text Box 1"/><a:graphic xmlns:a="${drawing}/main"><a:graphicData uri="${shape}"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2400000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="6350"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr><wps:txbx>${inside}</wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>`;
  const fallback = `<w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:189pt;height:47pt" type="#_x0000_t202"><v:textbox>${inside}</v:textbox></v:shape></w:pict>`;
  return `<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:wps="${shape}" Requires="wps">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent></w:r></w:p>`;
}

const decode = (xml) =>
  xml
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll(/&#39;|&apos;/gu, "'")
    .replaceAll('&amp;', '&');

/** What a reader sees, paragraph by paragraph; a line break is a new line. */
const shown = (xml) =>
  [...xml.matchAll(/<(w|a):p(?:>| [^>]*[^/]>).*?<\/\1:p>/gsu)].map(([paragraph]) =>
    decode(
      paragraph
        // A new line in the markup is a space on the page, in Word and on a slide.
        .replaceAll('\n', ' ')
        .replaceAll(/<(?:w|a):br(?:\/>|>.*?<\/a:br>)/gsu, '\n')
        .replaceAll('<w:tab/>', '\t')
        .split(/<[^>]*>/u)
        .join(''),
    ),
  );

export function fixtures({ load, file, bytesOf, check }) {
  const JSZip = load('jszip');
  const word = load('docx');
  const PptxGenJS = load('pptxgenjs');
  const Deck = PptxGenJS.default ?? PptxGenJS;

  const zipOf = async (parts) => {
    const zip = new JSZip();
    for (const [name, content] of Object.entries(parts)) zip.file(name, content);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  };
  const open = async (bytes) => {
    const zip = await JSZip.loadAsync(bytes);
    const parts = {};
    for (const entry of Object.values(zip.files)) {
      if (!entry.dir) parts[entry.name] = await entry.async('nodebuffer');
    }
    return parts;
  };
  /** The same package with some parts changed: new content, or a function of the old text. */
  const patch = async (bytes, changes) => {
    const parts = await open(bytes);
    for (const [name, change] of Object.entries(changes)) {
      const old = parts[name]?.toString('utf8') ?? '';
      parts[name] = typeof change === 'function' ? change(old) : change;
    }
    return zipOf(parts);
  };

  /** A Word file. `children` may hold strings; `section` is merged into the only section. */
  const docx = async (children, { section = {}, changes = {}, ...options } = {}) => {
    const content = children.map((child) =>
      typeof child === 'string' ? new word.Paragraph(child) : child,
    );
    const document = new word.Document({
      ...options,
      sections: [{ ...section, children: content }],
    });
    return patch(await word.Packer.toBuffer(document), changes);
  };

  /** A workbook from raw `<row>` markup: sheets of { name, rows, before, after }, and more parts. */
  const xlsx = async (sheets, { extra = {} } = {}) => {
    const list = sheets.map((sheet, index) => ({
      before: '',
      after: '',
      ...sheet,
      id: String(index + 1),
    }));
    const typed = (part, type) =>
      `<Override PartName="/${part}" ContentType="${SHEET_TYPE}.${type}+xml"/>`;
    const types = [
      typed('xl/workbook.xml', 'sheet.main'),
      typed('xl/styles.xml', 'styles'),
      ...list.map(({ id }) => typed(`xl/worksheets/sheet${id}.xml`, 'worksheet')),
      ...Object.keys(extra)
        .filter((name) => name.startsWith('xl/tables/'))
        .map((name) => typed(name, 'table')),
    ];
    const tabs = list.map(
      ({ id, name }) => `<sheet name="${name}" sheetId="${id}" r:id="rId${id}"/>`,
    );
    const parts = {
      '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.join('')}</Types>`,
      '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
      'xl/workbook.xml': `${HEAD}<workbook xmlns="${S}" xmlns:r="${R}"><sheets>${tabs.join('')}</sheets><calcPr calcId="191029"/></workbook>`,
      'xl/_rels/workbook.xml.rels': rels([
        ...list.map(({ id }) => [`rId${id}`, 'worksheet', `worksheets/sheet${id}.xml`]),
        ['rId99', 'styles', 'styles.xml'],
      ]),
      'xl/styles.xml': STYLES,
      ...extra,
    };
    for (const { id, rows, before, after } of list) {
      parts[`xl/worksheets/sheet${id}.xml`] =
        `${HEAD}<worksheet xmlns="${S}" xmlns:r="${R}">${before}<sheetData>${rows}</sheetData>${after}</worksheet>`;
    }
    return zipOf(parts);
  };

  /** Slides from functions that draw on a pptxgenjs slide. */
  const pptx = async (draw) => {
    const deck = new Deck();
    for (const fill of draw) fill(deck.addSlide());
    return deck.write({ outputType: 'nodebuffer' });
  };

  const partsOf = async (output) => open(await bytesOf(output));
  return {
    word,
    open,
    patch,
    zipOf,
    docx,
    xlsx,
    pptx,
    rels,
    textBox,
    shown,
    partsOf,
    partText: async (output, name) => (await partsOf(output))[name]?.toString('utf8') ?? '',
    plan: (...operations) => file('plan.json', JSON.stringify({ operations })),
    same: (got, wanted, what) => {
      const [a, b] = [JSON.stringify(got), JSON.stringify(wanted)];
      check(a === b, `${what}: wanted ${String(b)}, got ${String(a)}`);
    },
  };
}
