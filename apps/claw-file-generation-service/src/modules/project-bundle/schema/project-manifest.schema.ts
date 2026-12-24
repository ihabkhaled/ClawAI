import { z } from 'zod';

import {
  MANIFEST_MAX_ENTRIES,
  MANIFEST_MAX_PATH_CHARS,
  MANIFEST_MAX_TEXT_CHARS,
} from '../constants/project-bundle.constants';

const manifestText = z.string().max(MANIFEST_MAX_TEXT_CHARS);
const manifestPath = z.string().min(1).max(MANIFEST_MAX_PATH_CHARS);

/** The plan the model writes before any file. The settings limits apply on top of these shape bounds. */
export const projectManifestSchema = z.strictObject({
  title: manifestText.min(1),
  stack: manifestText.default(''),
  entry: manifestPath,
  runCommands: z.array(manifestText).max(MANIFEST_MAX_ENTRIES).default([]),
  files: z
    .array(
      z.strictObject({
        path: manifestPath,
        purpose: manifestText.default(''),
        allowEmpty: z.boolean().default(false),
      }),
    )
    .max(MANIFEST_MAX_ENTRIES)
    .default([]),
  /** Edit only: paths to remove from the base ZIP. */
  delete: z.array(manifestPath).max(MANIFEST_MAX_ENTRIES).default([]),
});
