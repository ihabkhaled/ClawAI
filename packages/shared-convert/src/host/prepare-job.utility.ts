import type { SettingDefinition, SettingType } from '@claw/shared-settings';
import { FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';

import { isHeavyEngine, jobLimitsFor, queueLimitsFor } from '../protocol/job-limits.utility';
import type { JobSettingValues } from '../protocol/job-limits.types';
import { convertWorkerSettings } from '../settings/convert-worker.settings';
import { ENGINE_SETTINGS, ENGINE_SWITCHES } from '../settings/engine-settings.constants';
import { imageEngineSettings } from '../settings/image.settings';
import { ocrSettings } from '../settings/ocr.settings';
import type { SentSettings } from '../settings/setting-values.types';
import type { JobRequest, PreparedJob, SettingsSource } from './prepare-job.types';

type JobSetting = SettingDefinition<SettingType.Int> | SettingDefinition<SettingType.Bool>;

function read(source: SettingsSource, definition: JobSetting): number | boolean {
  return source.get(definition as SettingDefinition<SettingType.Bool>);
}

export function readJobSettings(source: SettingsSource): JobSettingValues {
  return Object.fromEntries(
    Object.entries(convertWorkerSettings.settings).map(([name, definition]) => [
      name,
      read(source, definition),
    ]),
  ) as JobSettingValues;
}

/** What an admin set for the engine, ready for the job header. */
export function readEngineSettings(engine: FileEngineId, source: SettingsSource): SentSettings {
  const definitions = (ENGINE_SETTINGS.get(engine) ?? []).flatMap(
    (registry) => registry.definitions,
  );
  return Object.fromEntries(
    definitions.map((definition) => [definition.key, read(source, definition as JobSetting)]),
  );
}

/** The worker engines an admin has on: pass them to `findFileCapability`. */
export function enabledEngines(source: SettingsSource): Set<FileEngineId> {
  const isOn = source.get(convertWorkerSettings.settings.enabled);
  const engines = [...ENGINE_SWITCHES].filter(([, definition]) => isOn && source.get(definition));
  return new Set(engines.map(([engine]) => engine));
}

/** Everything a job carries, from the current settings; or the honest reason it is not sent. */
export function prepareJob(request: JobRequest, source: SettingsSource): PreparedJob {
  if (!enabledEngines(source).has(request.engine)) {
    return { ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
  }
  const values = readJobSettings(source);
  const limits = jobLimitsFor(request.engine, values);
  if (request.engine === FileEngineId.OCR) {
    limits.maxPages = Math.min(limits.maxPages, source.get(ocrSettings.settings.maxPages));
  }
  // A small drawing can ask for endless work: it holds its place for a shorter time than other jobs.
  const isDrawing = request.inputs.some(({ format }) => format === FileFormat.SVG);
  if (request.engine === FileEngineId.IMAGE && isDrawing) {
    const { svgTimeoutMs } = imageEngineSettings.settings;
    limits.timeoutMs = Math.min(limits.timeoutMs, source.get(svgTimeoutMs));
  }
  const bytes = request.inputs.reduce((sum, input) => sum + input.bytes, 0);
  const checks: [string, number, number][] = [
    [
      'inputFiles',
      request.inputs.length,
      isHeavyEngine(request.engine) ? values.heavyMaxInputFiles : values.maxInputFiles,
    ],
    ['inputBytes', bytes, limits.maxInputBytes],
  ];
  for (const [limit, got, max] of checks) {
    if (got > max) {
      return {
        ok: false,
        errorCode: FileErrorCode.LIMIT_EXCEEDED,
        errorParams: { limit, got, max },
      };
    }
  }
  return {
    ok: true,
    header: {
      ...request,
      limits,
      queue: queueLimitsFor(request.engine, values),
      settings: readEngineSettings(request.engine, source),
    },
  };
}
