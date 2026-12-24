import type { ComposeDto } from '../dto/compose.dto';
import { ComposeKind } from '../enums/compose-kind.enum';

/** Every stored file a spec names, once each, in the order the spec first uses them. */
export function assetIdsOf(request: ComposeDto): string[] {
  const { spec } = request;
  const named =
    request.kind === ComposeKind.MOTION
      ? request.spec.scenes.map((scene) => scene.assetId)
      : request.spec.clips.map((clip) => clip.assetId);
  return [...new Set([...named, spec.voiceAssetId, spec.musicAssetId])].filter(
    (assetId): assetId is string => assetId !== undefined,
  );
}
