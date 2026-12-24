import { StoryboardKind } from '../../enums/storyboard-kind.enum';
import { StoryboardShape } from '../../enums/storyboard-shape.enum';
import type {
  DirectorLimits,
  DirectorRequest,
  FilmedStoryboard,
} from '../../types/video-director.types';

export const LIMITS: DirectorLimits = {
  maxShots: 8,
  maxScenes: 12,
  maxTotalSeconds: 60,
  maxCharacters: 3,
  maxPlaces: 3,
  maxReferencesPerShot: 2,
  maxShotPromptChars: 400,
  maxTextChars: 200,
  maxItems: 6,
  maxSayCharsPerSecond: 16,
  maxMaterialChars: 4_000,
  maxReplyChars: 60_000,
  maxOutputTokens: 4_000,
};

export const FILMED_REQUEST: DirectorRequest = {
  kind: StoryboardKind.FILMED,
  request: 'a woman drinks coffee in a cafe',
  language: 'en',
  shape: StoryboardShape.WIDE,
  targetSeconds: 12,
  voice: true,
  music: false,
  captions: false,
  assets: [{ id: 'file-pic-1', kind: 'picture', name: 'anna.png' }],
};

export const filmedBoard = (): FilmedStoryboard => ({
  version: 1,
  kind: 'filmed',
  language: 'en',
  shape: StoryboardShape.WIDE,
  characters: [{ id: 'anna', description: 'woman in her 30s, green coat' }],
  places: [{ id: 'cafe', description: 'small warm cafe' }],
  shots: [
    {
      id: 's1',
      seconds: 6,
      prompt: 'Slow push-in on Anna at a window table.',
      characterIds: ['anna'],
      placeId: 'cafe',
      assetIds: ['file-pic-1'],
      say: 'Morning coffee.',
      keepSound: false,
    },
    {
      id: 's2',
      seconds: 6,
      prompt: 'Anna lifts the cup and smiles.',
      characterIds: ['anna'],
      placeId: 'cafe',
      assetIds: [],
      keepSound: false,
    },
  ],
});

export const reply = (value: unknown): string => JSON.stringify(value);
