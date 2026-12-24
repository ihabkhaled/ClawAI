import type { FileFormat } from '@claw/shared-types';

import { CONTENT_TYPES_PART, MAIN_PART, ROOT_RELS_PART } from '../constants/office-edit.constants';
import type { OfficePackage } from '../types/office-edit.types';
import { relationshipsOf, relationshipsPartOf } from './relationships.utility';
import { elements, readPart, writePart } from './xml.utility';

function rename(
  pack: OfficePackage,
  name: string,
  attribute: string,
  change: (value: string) => string,
): void {
  const document = readPart(pack, name);
  for (const node of elements(document, '*')) {
    const value = node.getAttribute(attribute) ?? '';
    if (value !== '' && value !== change(value)) {
      node.setAttribute(attribute, change(value));
    }
  }
  writePart(pack, name, document);
}

/**
 * Word for the web saves the text as `word/document2.xml`. Only the package's own list says so, and
 * everything here knows the usual name, so the part gets that name. The same package when it has it.
 */
export function withUsualMainPart(pack: OfficePackage, format: FileFormat): OfficePackage {
  const usual = MAIN_PART.get(format) ?? '';
  const folder = usual.slice(0, usual.lastIndexOf('/') + 1);
  const main = relationshipsOf(pack, '').find(({ type }) => type.endsWith('/officeDocument'))?.part;
  const isMoved = main?.startsWith(folder) === true && !main.slice(folder.length).includes('/');
  if (main === undefined || pack.has(usual) || !pack.has(main) || !isMoved) {
    return pack;
  }
  const names = new Map([
    [main, usual],
    [relationshipsPartOf(main), relationshipsPartOf(usual)],
  ]);
  const renamed: OfficePackage = new Map(
    [...pack].map(([name, bytes]) => [names.get(name) ?? name, bytes]),
  );
  rename(renamed, CONTENT_TYPES_PART, 'PartName', (value) =>
    value === `/${main}` ? `/${usual}` : value,
  );
  rename(renamed, ROOT_RELS_PART, 'Target', (value) =>
    value.replace(/^\//u, '') === main ? usual : value,
  );
  return renamed;
}
