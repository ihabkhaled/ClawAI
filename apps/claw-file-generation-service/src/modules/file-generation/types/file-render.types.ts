import type { fileRenderSettings } from '../constants/file-render.settings';

type Settings = typeof fileRenderSettings.settings;

/** The resolved values of the file-render settings, by their short names. */
export type FileRenderLimits = { [K in keyof Settings]: Settings[K]['default'] };
