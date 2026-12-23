import { OUTPUT_VERIFY_SETTINGS } from '@claw/shared-output-verify';
import { combineRegistries, defineRegistry } from '@claw/shared-settings';

import { documentTranslationSettings } from '../../document-translation';
import { fileGenerationSettingsRegistry } from '../../file-generation/constants/file-generation.settings';
import { fileRenderSettings } from '../../file-generation/constants/file-render.settings';
import { nicheFormatSettings } from '../../niche-formats';
import { projectBundleSettings } from '../../project-bundle';
import { visualsSettings } from '../../visuals';

/** Every setting this service hosts: the queue, each renderer and the output check (rules/76). */
export const fileGenerationHostRegistry = combineRegistries(
  fileGenerationSettingsRegistry,
  fileRenderSettings,
  nicheFormatSettings,
  visualsSettings,
  projectBundleSettings,
  documentTranslationSettings,
  defineRegistry('output', OUTPUT_VERIFY_SETTINGS),
);
