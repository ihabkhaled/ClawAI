import type { z } from 'zod';

import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { contactsSpecSchema } from '../schemas/niche-spec.schemas';
import type { Contact, NicheBuild } from '../types/niche.types';
import {
  countBlocks,
  escapeContentValue,
  joinContentLines,
  parseContentLines,
} from './content-line.utility';
import { assertCount } from './text.utility';

/** Arabic-Indic and Persian digits become ASCII; nothing else changes and no code is guessed. */
export function phoneText(number: string): string {
  // eslint-disable-next-line security/detect-unsafe-regex -- a single character class
  const ascii = number.replaceAll(/[\u{660}-\u{669}\u{6F0}-\u{6F9}]/gu, (digit) =>
    String((digit.codePointAt(0) ?? 0) & 0xf),
  );
  if (!/^\+?[0-9 ().*#-]+$/u.test(ascii)) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  return ascii;
}

function optionalLines(contact: Contact): string[] {
  const fields: [string, string | undefined][] = [
    ['ORG', contact.organization],
    ['TITLE', contact.title],
    ['ADR;TYPE=HOME', contact.address],
    ['URL', contact.url],
    ['NOTE', contact.note],
  ];
  return fields.flatMap(([name, value]) => {
    if (value === undefined) {
      return [];
    }
    // ADR has seven parts; a free-text address goes in the street part.
    const escaped = escapeContentValue(value);
    return [`${name}:${name.startsWith('ADR') ? `;;${escaped};;;;` : escaped}`];
  });
}

function cardLines(contact: Contact): string[] {
  const family = escapeContentValue(contact.familyName ?? '');
  const given = escapeContentValue(
    contact.givenName ?? (contact.familyName === undefined ? contact.fullName : ''),
  );
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${family};${given};;;`,
    `FN:${escapeContentValue(contact.fullName)}`,
    ...contact.phones.map((item) => `TEL;TYPE=${item.type ?? 'CELL'}:${phoneText(item.number)}`),
    ...contact.emails.map((email) => `EMAIL;TYPE=INTERNET:${escapeContentValue(email)}`),
    ...optionalLines(contact),
    'END:VCARD',
  ];
}

export function buildVcf(
  spec: z.infer<typeof contactsSpecSchema>,
  maxContacts: number,
): NicheBuild {
  assertCount(spec.contacts.length, maxContacts);
  const bytes = joinContentLines(spec.contacts.flatMap((contact) => cardLines(contact)));
  const lines = parseContentLines(bytes);
  const names = lines.filter((line) => line.name === 'FN').length;
  if (countBlocks(lines, 'VCARD') !== spec.contacts.length || names !== spec.contacts.length) {
    throw NicheError.verify('vcfCards');
  }
  return { bytes };
}
