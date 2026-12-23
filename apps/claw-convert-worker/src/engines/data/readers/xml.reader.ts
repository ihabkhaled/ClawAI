import { FileErrorCode } from '@claw/shared-types';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

import { XML_DOCTYPE } from '../data.constants';
import { DataError } from '../data.error';
import type { DataContext, Dataset } from '../data.types';
import { decodeText } from '../utilities/text.utility';
import { toTree } from '../utilities/tree.utility';

/** A DTD is refused before parsing, so no entity is ever defined, expanded or fetched. */
function parseXml(text: string): unknown {
  if (XML_DOCTYPE.test(text)) {
    throw new DataError(FileErrorCode.REFUSED_UNSAFE, { reason: 'xml_dtd' });
  }
  const valid = XMLValidator.validate(text);
  if (valid !== true) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax', line: valid.err.line });
  }
  try {
    return new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@',
      parseTagValue: false,
      parseAttributeValue: false,
      // Also turns on `&#233;` and `&#xE9;`: many exporters write every non-ASCII letter that way.
      htmlEntities: true,
      ignoreDeclaration: true,
      ignorePiTags: true,
    }).parse(text) as unknown;
  } catch {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax' });
  }
}

export function readXml(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const tree = toTree(parseXml(decodeText(bytes)), context);
  return Promise.resolve({ kind: 'tree', tree, notes: [], stringsOnly: true });
}
