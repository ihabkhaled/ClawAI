import { ENTITIES, FIELDS, PROVENANCE_MAX_CHARS } from './image.constants';

function escapeXml(value: string): string {
  return value.replaceAll(/[&<>"]/gu, (char) => ENTITIES.get(char) ?? char);
}

function between(xmp: string, start: number, endMarker: string): string {
  const end = xmp.indexOf(endMarker, start);
  return end === -1 ? '' : xmp.slice(start, end);
}

/** Plain text of one XMP property, written as an attribute or as an element. */
function valueOf(xmp: string, field: string): string {
  const attribute = xmp.indexOf(`${field}="`);
  if (attribute !== -1) {
    return between(xmp, attribute + field.length + 2, '"');
  }
  const open = xmp.indexOf(`<${field}`);
  if (open === -1) {
    return '';
  }
  const inner = between(xmp, xmp.indexOf('>', open) + 1, `</${field}>`);
  return inner.replaceAll(/<[^<>]*>/gu, ' ').trim();
}

/** A fresh XMP packet holding only the provenance of the original, or null when it had none. */
export function provenanceXmp(xmp: string | undefined): string | null {
  if (xmp === undefined) {
    return null;
  }
  const kept = FIELDS.flatMap((field) => {
    const value = valueOf(xmp, field)
      .slice(0, PROVENANCE_MAX_CHARS)
      .replaceAll(/&(?:amp|lt|gt|quot);/gu, ' ');
    return value === '' ? [] : [`<${field}>${escapeXml(value)}</${field}>`];
  });
  if (kept.length === 0) {
    return null;
  }
  return [
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"',
    ' xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"',
    ' xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/">',
    ...kept,
    '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>',
  ].join('');
}
