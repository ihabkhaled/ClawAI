import { Injectable, Optional } from '@nestjs/common';
import { platformModelApiStyleFor } from '@claw/shared-types';
import { classifyMediaOutputModel, modelMatchKey } from '@claw/shared-utilities';

import { PlatformAudioCatalogClient } from '../clients/platform-audio-catalog.client';
import { PLATFORM_SPEECH_CONNECTORS } from '../constants/platform-speech.constants';
import { HighlightModelCatalogClient } from '../../highlights/models/clients/highlight-model-catalog.client';
import { highlightPickKey } from '../../highlights/models/utilities/highlight-pick.utility';
import { PlatformModelChoiceProblem } from '../enums/platform-model-choice-problem.enum';
import type {
  PlatformModelChain,
  PlatformModelChange,
  PlatformModelChoiceRefusal,
} from '../types/platform-model-choice.types';
import {
  platformModelChanges,
  platformStyleMismatches,
} from '../utilities/platform-model-choice.utility';

/**
 * The save guard of every admin policy that selects platform-paid models (rules/71). A screen only
 * offers real models, and the server checks the choice again here: the style must be the
 * connector's, and a new or changed entry must be a model the catalog offers, on a connector a
 * platform client dials, that answers in text (never a media generator) and reads images where the
 * chain sends them. An entry the active version
 * already holds is never asked about, so a catalog outage cannot block an unrelated setting. A fact
 * that cannot be read never accepts a new entry.
 */
@Injectable()
export class PlatformModelChoiceService {
  /**
   * `audio` is optional only so a service built for a policy with no speech chain needs no second
   * client; a speech entry with no audio catalog is refused as unavailable, never accepted.
   */
  constructor(
    private readonly catalog: HighlightModelCatalogClient,
    @Optional() private readonly audio?: PlatformAudioCatalogClient,
  ) {}

  /** The check that needs no catalog; all a rollback to an already saved version is held to. */
  styleRefusalOf(chains: readonly PlatformModelChain[]): PlatformModelChoiceRefusal | null {
    const fields = platformStyleMismatches(chains);
    return fields.length === 0
      ? null
      : { problem: PlatformModelChoiceProblem.STYLE_MISMATCH, fields };
  }

  async refusalOf(
    chains: readonly PlatformModelChain[],
  ): Promise<PlatformModelChoiceRefusal | null> {
    const style = this.styleRefusalOf(chains);
    if (style !== null) return style;
    const changes = platformModelChanges(chains);
    const undialable = changes.filter(
      ({ entry }) =>
        platformModelApiStyleFor(entry.connector) === null ||
        classifyMediaOutputModel(entry.model, entry.connector) !== undefined,
    );
    // A speech entry must be on a connector file-service sends audio to (no refusal code of its own:
    // Live's policy maps every problem, so this one reads as "not a model this chain can use").
    undialable.push(
      ...changes.filter(
        (change) =>
          change.needsAudio === true &&
          !PLATFORM_SPEECH_CONNECTORS.includes(change.entry.connector) &&
          !undialable.includes(change),
      ),
    );
    if (undialable.length > 0) {
      return this.refusal(PlatformModelChoiceProblem.UNKNOWN_MODEL, undialable);
    }
    return changes.length === 0 ? null : this.catalogRefusalOf(changes);
  }

  private async catalogRefusalOf(
    changes: readonly PlatformModelChange[],
  ): Promise<PlatformModelChoiceRefusal | null> {
    const picks = changes.map(({ entry }) => ({ provider: entry.connector, model: entry.model }));
    const needsVision = changes.some((change) => change.needsVision);
    const needsAudio = changes.some((change) => change.needsAudio === true);
    const [offered, seeing, hearing] = await Promise.all([
      this.catalog.exposedKeys(picks),
      needsVision ? this.catalog.visionKeys() : Promise.resolve(new Set<string>()),
      needsAudio
        ? (this.audio?.audioKeys() ?? Promise.resolve(null))
        : Promise.resolve(new Set<string>()),
    ]);
    if (offered === null || seeing === null || hearing === null) {
      return this.refusal(PlatformModelChoiceProblem.CATALOG_UNAVAILABLE, changes);
    }
    const unknown = changes.filter(
      ({ entry, needsAudio: hears }) =>
        !offered.has(highlightPickKey({ provider: entry.connector, model: entry.model })) ||
        (hears === true && !hearing.has(modelMatchKey(entry.connector, entry.model))),
    );
    if (unknown.length > 0) {
      return this.refusal(PlatformModelChoiceProblem.UNKNOWN_MODEL, unknown);
    }
    const blind = changes.filter(
      (change) =>
        change.needsVision &&
        !seeing.has(modelMatchKey(change.entry.connector, change.entry.model)),
    );
    return blind.length === 0 ? null : this.refusal(PlatformModelChoiceProblem.NOT_VISION, blind);
  }

  private refusal(
    problem: PlatformModelChoiceProblem,
    changes: readonly PlatformModelChange[],
  ): PlatformModelChoiceRefusal {
    return { problem, fields: changes.map((change) => change.field) };
  }
}
