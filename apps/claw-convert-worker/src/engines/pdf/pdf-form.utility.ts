import { readFile } from 'node:fs/promises';

import { FileFormat, type FileJobInput } from '@claw/shared-types';
import { parse } from 'csv-parse/sync';
import {
  PDFCheckBox,
  type PDFDocument,
  PDFDropdown,
  type PDFField,
  type PDFFont,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
} from 'pdf-lib';

import { overLimit, PdfFailure, refuse } from './pdf-failure';
import { csvData, jsonData } from './pdf-form.schema';
import { drawValue } from './pdf-form-value.utility';
import { PdfReason } from './pdf-reason.enum';
import { FALSE_WORDS, TRUE_WORDS } from './pdf.constants';
import type { PdfFormRow, PdfWordField } from './pdf.types';

function parseRows(format: FileFormat, text: string): Record<string, string>[] {
  return format === FileFormat.CSV
    ? csvData.parse(parse(text, { columns: true, skip_empty_lines: true }))
    : jsonData.parse(JSON.parse(text));
}

/** The values to fill in: one JSON object, a JSON list of them, or a CSV with a header row. */
export async function readFormRows(
  data: FileJobInput,
  maxRows: number,
  maxFields: number,
): Promise<PdfFormRow[]> {
  const text = await readFile(data.path, 'utf8');
  let rows: Record<string, string>[];
  try {
    rows = parseRows(data.format, text.replace(/^\uFEFF/u, ''));
  } catch {
    return refuse(PdfReason.FORM_DATA_INVALID);
  }
  if (rows.length > maxRows) {
    overLimit(maxRows, rows.length, 'rows');
  }
  const mapped = rows.map((row) => new Map(Object.entries(row)));
  const widest = Math.max(0, ...mapped.map((row) => row.size));
  if (widest > maxFields) {
    overLimit(maxFields, widest, 'fields');
  }
  return widest > 0 ? mapped : refuse(PdfReason.FORM_DATA_INVALID);
}

function isDrawable(font: PDFFont, value: string): boolean {
  try {
    font.encodeText(value.replaceAll(/[\r\n\t]/gu, ' '));
    return true;
  } catch {
    return false;
  }
}

function holdsWords(field: PDFField): field is PdfWordField {
  return (
    field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList
  );
}

function setCheckBox(field: PDFCheckBox, value: string): void {
  const word = value.trim().toLowerCase();
  if (TRUE_WORDS.includes(word)) {
    field.check();
  } else if (FALSE_WORDS.includes(word)) {
    field.uncheck();
  } else {
    refuse(PdfReason.FIELD_VALUE_REJECTED);
  }
}

function setChoice(field: PDFDropdown | PDFOptionList | PDFRadioGroup, value: string): void {
  if (!field.getOptions().includes(value)) {
    refuse(PdfReason.FIELD_VALUE_REJECTED);
  }
  field.select(value);
}

function setField(field: PDFField, value: string): void {
  if (field instanceof PDFTextField) {
    field.setText(value);
  } else if (field instanceof PDFCheckBox) {
    setCheckBox(field, value);
  } else if (
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList ||
    field instanceof PDFRadioGroup
  ) {
    setChoice(field, value);
  } else {
    refuse(PdfReason.FIELD_VALUE_REJECTED);
  }
}

/** Fills the named fields and nothing else; the form stays editable. */
export async function fillForm(document: PDFDocument, row: PdfFormRow): Promise<void> {
  const form = document.getForm();
  const fields = new Map(form.getFields().map((field) => [field.getName(), field]));
  if (fields.size === 0) {
    refuse(PdfReason.NO_FORM_FIELDS);
  }
  const font = await document.embedFont(StandardFonts.Helvetica);
  const foreign: [PdfWordField, string][] = [];
  for (const [name, value] of row) {
    const field = fields.get(name);
    if (field === undefined) {
      refuse(PdfReason.UNKNOWN_FIELD, { fields: fields.size });
    }
    try {
      setField(field, value);
    } catch (error: unknown) {
      if (error instanceof PdfFailure) {
        throw error;
      }
      refuse(PdfReason.FIELD_VALUE_REJECTED);
    }
    if (holdsWords(field) && !isDrawable(font, value)) {
      foreign.push([field, value]);
    }
  }
  try {
    for (const [field, value] of foreign) {
      await drawValue(document, field, value);
    }
    form.updateFieldAppearances(font);
  } catch {
    refuse(PdfReason.SCRIPT_NOT_SUPPORTED);
  }
}
