import { FileEngineId } from '@claw/shared-types';

import { ComposeKind } from '../enums/compose-kind.enum';

export const ENGINE_BY_KIND: Readonly<Record<ComposeKind, FileEngineId>> = {
  [ComposeKind.MOTION]: FileEngineId.MOTION,
  [ComposeKind.ASSEMBLE]: FileEngineId.ASSEMBLE,
};

export const COMPOSE_STAGING_PREFIX = 'claw-compose-';
export const COMPOSE_SPEC_NAME = 'spec.json';
export const COMPOSE_DEFAULT_OUTPUT_NAME = 'video';
// invariant(security): shape bounds of one internal request; the registry limits are far below them
export const MAX_COMPOSE_ASSETS = 200;
export const MAX_COMPOSE_ID_CHARS = 128;
export const MAX_COMPOSE_NAME_CHARS = 255;
