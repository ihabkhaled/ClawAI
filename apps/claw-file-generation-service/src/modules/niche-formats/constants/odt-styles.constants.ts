import { TableAlign } from '../../file-generation/enums/document-node.enum';

/** Point sizes of heading levels 1 to 6. */
export const HEADING_POINTS: readonly number[] = [20, 16, 14, 12, 12, 12];

const both = (name: string, value: string): string => `${name}="${value}" `;
const bold =
  both('fo:font-weight', 'bold') +
  both('style:font-weight-asian', 'bold') +
  both('style:font-weight-complex', 'bold');
const italic =
  both('fo:font-style', 'italic') +
  both('style:font-style-asian', 'italic') +
  both('style:font-style-complex', 'italic');
const mono =
  both('style:font-name', 'Mono') +
  both('style:font-name-asian', 'Mono') +
  both('style:font-name-complex', 'Mono');
const size = (points: number): string =>
  ['fo:font-size', 'style:font-size-asian', 'style:font-size-complex']
    .map((name) => both(name, `${String(points)}pt`))
    .join('');

const space = (above: string, below: string): string =>
  `fo:margin-top="${above}" fo:margin-bottom="${below}" `;

const CELL_ALIGN: readonly (readonly [TableAlign, string])[] = [
  [TableAlign.NONE, 'start'],
  [TableAlign.LEFT, 'left'],
  [TableAlign.CENTER, 'center'],
  [TableAlign.RIGHT, 'right'],
];

/** Each paragraph style as name, paragraph properties and text properties. */
const PARAGRAPHS: readonly (readonly [string, string, string])[] = [
  ['Line', '', ''],
  ['Text', space('0cm', '0.25cm'), ''],
  ['Item', space('0cm', '0.1cm'), ''],
  [
    'Quote',
    `${space('0cm', '0.25cm')}fo:margin-left="1cm" fo:margin-right="1cm" `,
    `${italic}fo:color="#555555" `,
  ],
  ['Code', 'fo:background-color="#f3f3f3" fo:padding="0.05cm" ', mono + size(10)],
  ['Rule', `${space('0cm', '0.4cm')}fo:border-bottom="0.5pt solid #999999" `, size(6)],
  ...HEADING_POINTS.map(
    (points, index) =>
      [
        `Heading${String(index + 1)}`,
        `${space('0.45cm', '0.2cm')}fo:keep-with-next="always" `,
        bold + size(points),
      ] as const,
  ),
];

/** "Start" is the right side of right-to-left text, but LibreOffice reads it as the left one. */
function paragraphStyle(name: string, align: string, layout: string, text: string): string {
  return ['lr', 'rl']
    .map(
      (direction) =>
        `<style:style style:name="${name}-${direction}" style:family="paragraph">` +
        `<style:paragraph-properties style:writing-mode="${direction}-tb" fo:text-align="${direction === 'rl' && align === 'start' ? 'right' : align}" ${layout}/>` +
        `<style:text-properties ${text}/></style:style>`,
    )
    .join('');
}

/** Text styles are named by their marks: `Tbi` is bold italic, `Tc` is code. */
const TEXT_MARKS: readonly (readonly [string, string])[] = [
  ['b', bold],
  ['i', italic],
  ['s', 'style:text-line-through-style="solid" style:text-line-through-type="single" '],
  ['c', mono],
];

function textStyles(): string {
  return Array.from({ length: 2 ** TEXT_MARKS.length - 1 }, (_, index) => {
    const used = TEXT_MARKS.filter((__, bit) => Math.floor((index + 1) / 2 ** bit) % 2 === 1);
    const name = used.map(([mark]) => mark).join('');
    const properties = used.map(([, value]) => value).join('');
    return `<style:style style:name="T${name}" style:family="text"><style:text-properties ${properties}/></style:style>`;
  }).join('');
}

function listStyle(name: string, level: (depth: number, attributes: string) => string): string {
  const levels = Array.from({ length: 10 }, (_, index) => {
    const indent = `${String((index + 1) * 0.75)}cm`;
    return [
      level(index, `text:level="${String(index + 1)}"`),
      '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">',
      `<style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${indent}" `,
      `fo:text-indent="-0.6cm" fo:margin-left="${indent}"/></style:list-level-properties>`,
      `</text:list-level-style-${name.toLowerCase()}>`,
    ].join('');
  });
  return `<text:list-style style:name="${name}">${levels.join('')}</text:list-style>`;
}

export const ODT_FONTS =
  '<office:font-face-decls><style:font-face style:name="Mono" svg:font-family="\'Courier New\'" ' +
  'style:font-family-generic="modern" style:font-pitch="fixed"/></office:font-face-decls>';

export const ODT_STYLES = [
  ...PARAGRAPHS.map(([name, layout, text]) => paragraphStyle(name, 'start', layout, text)),
  ...CELL_ALIGN.map(([name, align]) => paragraphStyle(`Cell${name}`, align, '', '')),
  textStyles(),
  listStyle(
    'Bullet',
    (depth, level) =>
      `<text:list-level-style-bullet ${level} text:bullet-char="${depth % 2 === 0 ? '•' : '◦'}">`,
  ),
  listStyle(
    'Number',
    (_, level) =>
      `<text:list-level-style-number ${level} style:num-format="1" style:num-suffix=".">`,
  ),
  ...['lr', 'rl'].map(
    (direction) =>
      `<style:style style:name="Table-${direction}" style:family="table"><style:table-properties ` +
      `style:width="17cm" table:align="margins" fo:margin-bottom="0.35cm" style:writing-mode="${direction}-tb"/></style:style>`,
  ),
  '<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties ' +
    'fo:border="0.5pt solid #999999" fo:padding="0.12cm"/></style:style>',
].join('');
