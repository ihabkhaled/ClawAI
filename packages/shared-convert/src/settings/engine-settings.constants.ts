import type { SettingDefinition, SettingsRegistry, SettingType } from '@claw/shared-settings';
import { FileEngineId } from '@claw/shared-types';

import { assembleSettings } from './assemble.settings';
import { motionSettings } from './motion.settings';
import { archiveSettings } from './archive.settings';
import { convertAudioSettings } from './audio.settings';
import { compareSettings } from './compare.settings';
import { convertWorkerSettings } from './convert-worker.settings';
import { dataEngineSettings } from './data.settings';
import { imageEngineSettings } from './image.settings';
import { mailMergeSettings } from './mail-merge.settings';
import { ocrLanguageSettings, ocrSettings } from './ocr.settings';
import { officeEditSettings } from './office-edit.settings';
import { pdfSettings } from './pdf.settings';
import { slideshowSettings } from './slideshow.settings';
import { videoEngineSettings } from './video.settings';

/** What travels with a job of each engine. Compare and mail merge read their tables with `data`. */
export const ENGINE_SETTINGS: ReadonlyMap<FileEngineId, readonly SettingsRegistry[]> = new Map([
  [FileEngineId.ARCHIVE, [archiveSettings]],
  [FileEngineId.AUDIO, [convertAudioSettings]],
  [FileEngineId.COMPARE, [compareSettings, dataEngineSettings]],
  [FileEngineId.DATA, [dataEngineSettings]],
  [FileEngineId.ASSEMBLE, [assembleSettings]],
  [FileEngineId.IMAGE, [imageEngineSettings]],
  [FileEngineId.MAIL_MERGE, [mailMergeSettings, dataEngineSettings]],
  [FileEngineId.MOTION, [motionSettings]],
  [FileEngineId.OCR, [ocrSettings, ocrLanguageSettings]],
  [FileEngineId.OFFICE_EDIT, [officeEditSettings]],
  [FileEngineId.PDF, [pdfSettings]],
  [FileEngineId.VIDEO, [videoEngineSettings, slideshowSettings]],
]);

/** The one switch that turns a whole engine off. */
export const ENGINE_SWITCHES: ReadonlyMap<
  FileEngineId,
  SettingDefinition<SettingType.Bool>
> = new Map([
  [FileEngineId.ARCHIVE, archiveSettings.settings.enabled],
  [FileEngineId.AUDIO, convertWorkerSettings.settings.audioEnabled],
  [FileEngineId.COMPARE, compareSettings.settings.enabled],
  [FileEngineId.DATA, dataEngineSettings.settings.enabled],
  [FileEngineId.ASSEMBLE, assembleSettings.settings.enabled],
  [FileEngineId.IMAGE, imageEngineSettings.settings.enabled],
  [FileEngineId.MAIL_MERGE, mailMergeSettings.settings.enabled],
  [FileEngineId.MOTION, motionSettings.settings.enabled],
  [FileEngineId.OCR, ocrSettings.settings.enabled],
  [FileEngineId.OFFICE_EDIT, officeEditSettings.settings.enabled],
  [FileEngineId.PDF, pdfSettings.settings.enabled],
  [FileEngineId.VIDEO, convertWorkerSettings.settings.videoEnabled],
]);

/** Every registry the calling service hosts: `combineRegistries(own, ...CONVERT_REGISTRIES)`. */
export const CONVERT_REGISTRIES: readonly SettingsRegistry[] = [
  convertWorkerSettings,
  ...new Set([...ENGINE_SETTINGS.values()].flat()),
];
