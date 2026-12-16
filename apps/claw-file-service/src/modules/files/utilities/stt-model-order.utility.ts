import { STT_CONFIGURABLE_PROVIDER } from '../constants/stt-accuracy.constants';
import { TRANSCRIPTION_MODELS_PREFIX } from '../constants/transcription.constants';
import { type TranscriptionCapability } from '../types/transcription.types';
import { type SttLanguageProfile } from '../types/stt-accuracy.types';

function keyOf(model: string): string {
  const lower = model.toLowerCase();
  return lower.startsWith(TRANSCRIPTION_MODELS_PREFIX)
    ? lower.slice(TRANSCRIPTION_MODELS_PREFIX.length)
    : lower;
}

/**
 * The model asked for FIRST for this language: the hard-language model for a hard language, else the
 * easy-language one. The caller checks it against the catalogue (`findPreferredModels`) and puts it in
 * front of the normal walk (`preferCandidates`); an entry the catalogue does not hold is dropped there.
 */
export function preferredModelsFor(
  profile: SttLanguageProfile,
  models: { hardModel: string; easyModel: string },
): TranscriptionCapability[] {
  return [
    {
      provider: STT_CONFIGURABLE_PROVIDER,
      model: profile.isHard ? models.hardModel : models.easyModel,
    },
  ];
}

/**
 * The capability for the second listening: the configured re-check model when it is one of the walk's
 * and is not the one that made the transcript; else any other candidate of the walk; else the same one
 * (the catalogue offers only one). `undefined` when the walk is empty.
 */
export function pickRecheckCapability(
  candidates: readonly TranscriptionCapability[],
  used: TranscriptionCapability,
  recheckModel: string,
): TranscriptionCapability | undefined {
  const isUsed = (candidate: TranscriptionCapability): boolean =>
    candidate.provider === used.provider && keyOf(candidate.model) === keyOf(used.model);
  const others = candidates.filter((candidate) => !isUsed(candidate));
  const configured = others.find(
    (candidate) =>
      candidate.provider === STT_CONFIGURABLE_PROVIDER &&
      keyOf(candidate.model) === keyOf(recheckModel),
  );
  return configured ?? others.at(0) ?? candidates.find(isUsed);
}
