import {
  archiveSettings,
  assembleSettings,
  compareSettings,
  convertAudioSettings,
  dataEngineSettings,
  imageEngineSettings,
  mailMergeSettings,
  motionSettings,
  ocrLanguageSettings,
  ocrSettings,
  officeEditSettings,
  pdfSettings,
  settingValues,
  slideshowSettings,
  videoEngineSettings,
} from '@claw/shared-convert';
import { FileEngineId } from '@claw/shared-types';

import type { EngineLoaders } from '../core/types/job.types';

/**
 * The engine registry: one line per engine, made fresh for each job with what an admin set. Loading
 * is lazy, so a job process holds one engine's libraries and the server process none of them.
 */
export const ENGINE_LOADERS: EngineLoaders = new Map([
  [
    FileEngineId.DATA,
    async (sent) =>
      (await import('./data/index')).createDataEngine(settingValues(dataEngineSettings, sent)),
  ],
  [
    FileEngineId.ARCHIVE,
    async (sent) =>
      (await import('./archive/index')).createArchiveEngine(settingValues(archiveSettings, sent)),
  ],
  [
    FileEngineId.IMAGE,
    async (sent) =>
      (await import('./image/index')).createImageEngine(settingValues(imageEngineSettings, sent)),
  ],
  [
    FileEngineId.AUDIO,
    async (sent) =>
      (await import('./audio/index')).createAudioEngine(settingValues(convertAudioSettings, sent)),
  ],
  [
    FileEngineId.VIDEO,
    async (sent) =>
      (await import('./slideshow/index')).createVideoWithSlideshowEngine(
        settingValues(videoEngineSettings, sent),
        settingValues(slideshowSettings, sent),
      ),
  ],
  [
    FileEngineId.PDF,
    async (sent) => (await import('./pdf/index')).createPdfEngine(settingValues(pdfSettings, sent)),
  ],
  [
    FileEngineId.OFFICE_EDIT,
    async (sent) =>
      (await import('./office-edit/index')).createOfficeEditEngine(
        settingValues(officeEditSettings, sent),
      ),
  ],
  [
    FileEngineId.OCR,
    async (sent) => {
      const { createOcrEngine, enabledLanguages } = await import('./ocr/index');
      const languages = enabledLanguages(settingValues(ocrLanguageSettings, sent));
      return createOcrEngine({ ...settingValues(ocrSettings, sent), languages });
    },
  ],
  [
    FileEngineId.COMPARE,
    async (sent) =>
      (await import('./compare/index')).createCompareEngine({
        ...settingValues(compareSettings, sent),
        data: settingValues(dataEngineSettings, sent),
      }),
  ],
  [
    FileEngineId.MAIL_MERGE,
    async (sent) =>
      (await import('./mail-merge/index')).createMailMergeEngine(
        settingValues(mailMergeSettings, sent),
        settingValues(dataEngineSettings, sent),
      ),
  ],
  [
    FileEngineId.MOTION,
    async (sent) =>
      (await import('./motion/index')).createMotionEngine(settingValues(motionSettings, sent)),
  ],
  [
    FileEngineId.ASSEMBLE,
    async (sent) =>
      (await import('./assemble/index')).createAssembleEngine(
        settingValues(assembleSettings, sent),
      ),
  ],
]);
