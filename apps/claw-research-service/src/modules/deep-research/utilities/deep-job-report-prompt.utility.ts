import { addressesAModel } from '../../validation/utilities/claim-model-sentences.utility';
import { dataBlock, promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import {
  DEEP_JOB_REPORT_EXCERPT_CHARS,
  DEEP_JOB_REPORT_MAX_SOURCES,
  DEEP_JOB_REPORT_SYSTEM,
  DEEP_JOB_REPORT_TITLE_CHARS,
} from '../constants/deep-job-report.constants';
import type { ModelPrompt } from '../../validation/types/claim-model.types';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { DeepJobReportMaterial, DeepJobSeeds } from '../types/deep-research.types';

/** The job's best sources, numbered. A source that talks to a model is never sent. */
export function reportMaterialOf(bundle: EvidenceBundle): DeepJobReportMaterial[] {
  return bundle.items
    .filter((item) => !addressesAModel(`${item.title ?? ''}\n${item.snippet}`))
    .slice(0, DEEP_JOB_REPORT_MAX_SOURCES)
    .map((item, position) => ({
      index: position + 1,
      url: item.url,
      title: promptLine((item.title ?? '').slice(0, DEEP_JOB_REPORT_TITLE_CHARS)),
      excerpt: promptLine(item.snippet.slice(0, DEEP_JOB_REPORT_EXCERPT_CHARS)),
    }));
}

/** The question and the sources go only between the nonce markers; the system text is fixed. */
export function reportPrompt(
  seeds: DeepJobSeeds,
  material: readonly DeepJobReportMaterial[],
  nonce: string,
): ModelPrompt {
  return {
    system: DEEP_JOB_REPORT_SYSTEM,
    user: dataBlock(
      [
        `Question: ${promptLine(seeds.topic)}`,
        ...seeds.questions.map((question) => `Also asked: ${promptLine(question)}`),
        ...material.flatMap((source) => [
          `Source ${String(source.index)}: ${source.title}`,
          `  ${source.excerpt}`,
        ]),
      ],
      nonce,
    ),
  };
}
