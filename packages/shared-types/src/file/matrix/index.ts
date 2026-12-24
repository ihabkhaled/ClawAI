import type { FileCapability } from '../capability.types';
import { ARCHIVE_CAPABILITIES } from './archive';
import { AUDIO_CAPABILITIES } from './audio';
import { COMPARE_CAPABILITIES } from './compare';
import { COMPOSE_CAPABILITIES } from './compose';
import { CREATE_CAPABILITIES } from './create';
import { DATA_CAPABILITIES } from './data';
import { IMAGE_CAPABILITIES } from './image';
import { LINK_CAPABILITIES } from './link';
import { MAIL_MERGE_CAPABILITIES } from './mail-merge';
import { NICHE_CAPABILITIES } from './niche';
import { OCR_CAPABILITIES } from './ocr';
import { OFFICE_CAPABILITIES } from './office';
import { OFFICE_EDIT_CAPABILITIES } from './office-edit';
import { PDF_CAPABILITIES } from './pdf';
import { PROJECT_CAPABILITIES } from './project';
import { TRANSLATE_CAPABILITIES } from './translate';
import { VIDEO_CAPABILITIES } from './video';
import { VISUALS_CAPABILITIES } from './visuals';

/**
 * Not in this table = refuse and name the nearest supported option. The model never decides support.
 * The first match wins: rows that need an op come first, then the narrow before the wide.
 */
export const FILE_CAPABILITY_MATRIX: readonly FileCapability[] = [
  ...COMPARE_CAPABILITIES,
  ...MAIL_MERGE_CAPABILITIES,
  ...TRANSLATE_CAPABILITIES,
  ...CREATE_CAPABILITIES,
  ...OFFICE_EDIT_CAPABILITIES,
  ...DATA_CAPABILITIES,
  ...ARCHIVE_CAPABILITIES,
  ...IMAGE_CAPABILITIES,
  ...AUDIO_CAPABILITIES,
  ...VIDEO_CAPABILITIES,
  ...PDF_CAPABILITIES,
  ...NICHE_CAPABILITIES,
  ...VISUALS_CAPABILITIES,
  ...LINK_CAPABILITIES,
  ...OFFICE_CAPABILITIES,
  ...OCR_CAPABILITIES,
  ...PROJECT_CAPABILITIES,
  ...COMPOSE_CAPABILITIES,
];
