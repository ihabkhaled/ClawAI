import { z } from 'zod';

const scalar = z.union([z.string(), z.number(), z.boolean()]).transform(String);
const jsonRow = z.record(z.string(), scalar);

/** One object, or a list of them; values are plain text, numbers or yes/no, never nested. */
export const jsonData = z.union([jsonRow.transform((row) => [row]), z.array(jsonRow)]);
export const csvData = z.array(z.record(z.string(), z.string()));
