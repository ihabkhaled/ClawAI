import { Module } from '@nestjs/common';

import { HighlightModelCatalogClient } from '../highlights/models/clients/highlight-model-catalog.client';
import { PlatformAudioCatalogClient } from './clients/platform-audio-catalog.client';
import { PlatformModelChoiceService } from './services/platform-model-choice.service';

/**
 * The save guard of the Live and Highlight Studio policies. The catalog client holds no state, so
 * providing it here beside the models module is safe.
 */
@Module({
  providers: [HighlightModelCatalogClient, PlatformAudioCatalogClient, PlatformModelChoiceService],
  exports: [PlatformModelChoiceService],
})
export class ModelChoiceModule {}
