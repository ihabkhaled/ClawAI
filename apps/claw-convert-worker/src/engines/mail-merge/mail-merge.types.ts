import type { mailMergeSettings, SettingValuesOf } from '@claw/shared-convert';

import type { DataSettingValues } from '../data/data.types';

export type MailMergeValues = SettingValuesOf<typeof mailMergeSettings>;

/** `data` holds the data engine's own bounds: its readers open the table. */
export type MergeTableOptions = {
  values: MailMergeValues;
  data: DataSettingValues;
  maxEntries: number;
  sheet: number;
};

/** Header names and the text of every cell, exactly as it will be written. */
export type MergeTable = { columns: string[]; rows: string[][]; hasLostFormatting: boolean };

/**
 * A template whose placeholders are already tokens. Token n stands for one table column; `render`
 * fills one row and `combine` joins every row into one document.
 */
export type MergeTemplate = {
  render: (values: readonly string[]) => Promise<Buffer>;
  /** Refuses as soon as the copies together pass `maxBytes`, before they are joined. */
  combine: (rows: readonly (readonly string[])[], maxBytes: number) => Promise<Buffer>;
};

/** Gives the token for a placeholder name, or null to leave the text as it is. */
export type TokenFor = (name: string, isDoubleBrace: boolean) => string | null;

export type MergedDocument = { name: string; bytes: Buffer };

/** A Word field whose end has not been read yet. */
export type OpenField = { instruction: string; hasResult: boolean };
