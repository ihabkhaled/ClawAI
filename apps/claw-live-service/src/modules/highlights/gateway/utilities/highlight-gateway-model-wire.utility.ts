import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightGatewayModelReply,
  HighlightWireableModelResult,
} from '../types/highlight-gateway.types';

/** A model result as JSON: amounts become digit strings. */
export function toHighlightGatewayModelReply(
  result: HighlightWireableModelResult,
): HighlightGatewayModelReply {
  if (result.kind !== HighlightModelResultKind.OK) return result;
  return {
    ...result,
    costMicroUsd: result.costMicroUsd === null ? null : result.costMicroUsd.toString(),
    chargedMicroUsd: result.chargedMicroUsd.toString(),
  };
}
