import { type MediaCapabilityState } from '../../../common/enums/media-capability-state.enum';

/** What one (provider, model) can take natively, per media kind. */
export type ModelMediaCapabilities = {
  vision: MediaCapabilityState;
  audioInput: MediaCapabilityState;
  videoInput: MediaCapabilityState;
};

/** One row of connector-service's `GET /internal/connectors/models-snapshot`. */
export type ModelsSnapshotEntry = {
  provider: string;
  modelKey: string;
  modalitiesIn?: string[];
  /** The model's output ceiling, when the catalog knows it (ADR-125). */
  maxOutputTokens?: number | null;
  /** The whole context window, when the vendor publishes it. */
  contextWindowTokens?: number | null;
  exposure?: string;
  kind?: string;
  /** F093: prompt caching switched on for this model by an administrator. */
  promptCaching?: boolean;
  /** The vendor reports that this model takes function tools. Absent from an older connector-service. */
  supportsTools?: boolean;
  /** Reasoning-effort values the model accepts; absent or empty = none known. */
  effortValues?: string[];
};

/** The snapshot keyed by `modelMatchKey(provider, modelKey)`. */
export type ModelsSnapshotIndex = ReadonlyMap<string, ModelsSnapshotEntry>;

/** A model a user could pick instead, in the id shape the catalog uses. */
export type MediaCapableModel = {
  provider: string;
  model: string;
};

/**
 * What the video router needs: the selected model's catalog answer and every
 * video-capable exposed chat model, or null when the snapshot is unavailable.
 */
export type VideoRoutingCapability = {
  selected: MediaCapabilityState;
  capableModels: MediaCapableModel[] | null;
};
