import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { RUNTIME_V2_READ_ONLY_RISK_CLASSES } from '../constants/runtime-v2.constants';
import {
  RUNTIME_V2_READ_ONLY_REFUSED_CODE,
  RUNTIME_V2_READ_ONLY_REFUSED_MESSAGE,
} from '../constants/runtime-v2-failure.constants';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import { excerpt } from './runtime-v2-failure.utility';
import { RuntimeV2ReadOnlyRefusal } from './runtime-v2-read-only-refusal.error';

/** True when every risk class the definition declares is a pure read. A definition with none declared is not. */
export function isReadOnlyTool(definition: ToolDefinitionDto): boolean {
  return (
    definition.riskClasses.length > 0 &&
    definition.riskClasses.every((riskClass) =>
      RUNTIME_V2_READ_ONLY_RISK_CLASSES.includes(riskClass),
    )
  );
}

/**
 * The one choke point of read-only. The loop calls it for every tool request a model makes, on the first turn, on
 * every continuation and on every repair or correction turn, before the request becomes an invocation. A run that is
 * not read-only is never affected. A request whose definition cannot be found is refused too: access is only ever
 * narrowed here, never widened by something the loop could not look up.
 */
export function refuseNonReadInvocation(
  run: { readonly readOnly: boolean },
  definition: ToolDefinitionDto | undefined,
  requestedName: string,
): void {
  if (!run.readOnly) return;
  if (definition !== undefined && isReadOnlyTool(definition)) return;
  throw new RuntimeV2ReadOnlyRefusal(requestedName, definition?.riskClasses ?? []);
}

/** The admitted definition a model's request names, by name and version. */
export function findRequestedDefinition(
  definitions: readonly ToolDefinitionDto[],
  toolName: string,
  toolVersion: string,
): ToolDefinitionDto | undefined {
  return definitions.find(
    (definition) => definition.name === toolName && definition.version === toolVersion,
  );
}

/** The failure a read-only run ends with once the model has been told and asks again. */
export function readOnlyRefusedFailure(refusal: RuntimeV2ReadOnlyRefusal): BusinessException {
  return new BusinessException(
    `${RUNTIME_V2_READ_ONLY_REFUSED_MESSAGE} ${excerpt(refusal.message)}`,
    RUNTIME_V2_READ_ONLY_REFUSED_CODE,
    HttpStatus.FORBIDDEN,
  );
}
