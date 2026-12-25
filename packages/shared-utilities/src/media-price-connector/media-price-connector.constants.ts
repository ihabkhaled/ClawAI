import { IMAGE_CAPABILITY_PROVIDER_BY_CONNECTOR } from '../image-output-model/image-output-model.constants';
import { VIDEO_PROVIDER_CONNECTORS } from '../video-generation/video-generation.constants';

/**
 * Every hosted media adapter name and the connector its published prices are stored under. A name that is not
 * here (a local image runtime, `AUDIO_AUTO`, anything unknown) is not mapped, so it stays unpriced.
 */
export const MEDIA_ADAPTER_PRICE_CONNECTORS: ReadonlyMap<string, string> = new Map([
  ...VIDEO_PROVIDER_CONNECTORS,
  ['VIDEO_OPENROUTER', 'OPENROUTER'],
  ...[...IMAGE_CAPABILITY_PROVIDER_BY_CONNECTOR].map(([connector, adapter]): [string, string] => [
    adapter,
    connector,
  ]),
  ['AUDIO_OPENAI', 'OPENAI'],
  ['AUDIO_GEMINI', 'GEMINI'],
  ['AUDIO_XAI', 'GROK'],
  ['AUDIO_OPENROUTER', 'OPENROUTER'],
]);
