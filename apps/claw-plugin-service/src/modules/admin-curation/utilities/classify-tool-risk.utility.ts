import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { type ClassifyToolRiskInput } from '../types/tool-risk.types';

/** Words in a tool name that mean it removes something. Whole words only (split on _ - . and camelCase). */
const DESTRUCTIVE_WORDS: ReadonlySet<string> = new Set([
  'delete',
  'remove',
  'purge',
  'drop',
  'destroy',
  'erase',
  'wipe',
  'truncate',
  'revoke',
  'terminate',
  'uninstall',
  'deactivate',
]);

/** Words that move money or messages out of the account: never lower than WRITE, whatever else the name says. */
const WRITE_FLOOR_WORDS: ReadonlySet<string> = new Set([
  'transfer',
  'pay',
  'payment',
  'payout',
  'refund',
  'charge',
  'send',
  'publish',
  'post',
  'invite',
  'share',
]);

/** Splits snake_case, kebab-case, dotted and camelCase names into lower-case words. */
export function toolNameWords(name: string): string[] {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
}

/**
 * WRITE unless a person curated the tool as READ. A name that suggests removing something is
 * DESTRUCTIVE, a name that suggests sending or paying is at least WRITE (so it can never be READ,
 * even if it was listed as one). The server's `destructiveHint: true` raises to DESTRUCTIVE; its
 * `readOnlyHint` is ignored: a server must not be able to lower the risk of its own tool.
 */
export function classifyToolRisk(input: ClassifyToolRiskInput): RiskLevel {
  const words = toolNameWords(input.name);
  if (input.hints?.destructiveHint === true) return RiskLevel.DESTRUCTIVE;
  if (words.some((word) => DESTRUCTIVE_WORDS.has(word))) return RiskLevel.DESTRUCTIVE;
  const floor = words.some((word) => WRITE_FLOOR_WORDS.has(word));
  const curatedRead = !floor && (input.curatedReadTools ?? []).includes(input.name);
  return curatedRead ? RiskLevel.READ : RiskLevel.WRITE;
}

/** The higher of two risks. */
export function maxRisk(first: RiskLevel, second: RiskLevel): RiskLevel {
  const order = [RiskLevel.READ, RiskLevel.WRITE, RiskLevel.DESTRUCTIVE];
  return order.indexOf(first) >= order.indexOf(second) ? first : second;
}
