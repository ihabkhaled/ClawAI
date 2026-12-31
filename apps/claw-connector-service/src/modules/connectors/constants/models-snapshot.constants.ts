import { type SnapshotView } from '../types/snapshot-view.types';

/**
 * Modality string the models snapshot emits for native video input.
 *
 * Must be a member of routing-service's Prisma `ModalityKind` enum
 * (`VIDEO_INPUT`) — routing-service writes `modalitiesIn` straight into that
 * enum column, so any other spelling makes the row's upsert throw.
 */
export const SNAPSHOT_VIDEO_INPUT_MODALITY = 'VIDEO_INPUT';

/**
 * What each caller of the models snapshot reads (`?view=`). With thousands of models the full
 * answer is over a megabyte, and several callers wait only a few seconds. No view, or a view this
 * build does not know, answers everything, so callers and connector-service can roll in any order.
 */
export const SNAPSHOT_VIEWS: Readonly<Record<string, SnapshotView>> = {
  // chat-service: what a picked model can do.
  capability: {
    fields: [
      'provider',
      'modelKey',
      'modalitiesIn',
      'maxOutputTokens',
      'contextWindowTokens',
      'exposure',
      'kind',
      'promptCaching',
      'supportsTools',
      'effortValues',
    ],
  },
  // chat-service: the picture, video, speech and music models a user may use.
  media: {
    fields: ['provider', 'modelKey', 'mediaKind', 'audioKind', 'exposure'],
    keeps: (model) => model.mediaKind !== undefined && model.exposure === 'EXPOSED',
  },
  // file-service: who can transcribe. Every row, a provider counts as connected from any of them.
  audio: { fields: ['provider', 'modelKey', 'modalitiesIn', 'exposure'] },
  // routing-service: the chat models AUTO may pick.
  exposed: {
    fields: ['provider', 'modelKey', 'exposure', 'kind'],
    keeps: (model) => model.exposure === 'EXPOSED' && (model.kind ?? 'CHAT') === 'CHAT',
  },
  // live-service: Highlight model choice and replacements.
  highlight: {
    fields: [
      'provider',
      'modelKey',
      'modalitiesIn',
      'modalitiesOut',
      'mediaKind',
      'exposure',
      'kind',
      'inputCostPerMTokMicroUsd',
      'outputCostPerMTokMicroUsd',
    ],
  },
};
