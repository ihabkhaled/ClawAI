import { Logger } from '@nestjs/common';
import picomatch from 'picomatch';

import { POLICY_GLOB_OPTIONS } from '../constants/policy-regex.constants';
import { CapabilityClass } from '../enums/capability-class.enum';
import { createPatternBudget, runWithinPatternBudget } from './pattern-budget.utility';
import { assertPolicyInputCheckable } from './policy-input-limit.utility';
import type { PatternBudget } from '../types/pattern-budget.types';
import type { RiskAssessmentInput } from '../../modules/agent/types/capability.types';

const logger = new Logger('PolicyTargetMatcherUtility');

/**
 * Stream 10 — evaluates `AccessPolicy.targetMatcherJson` against a
 * proposed capability invocation. Per-class matcher shapes are
 * documented in `capability-policy.constants.ts`. Returning `true`
 * means "this policy applies to this invocation."
 *
 * Hard rules:
 *  - Glob match uses picomatch with case-insensitive default for FS.
 *  - All regex matchers compile via `safeRegexTest` with try/catch — bad
 *    regex falls back to false (logged once).
 *  - A regex never runs on more than `MAX_POLICY_INPUT_LENGTH` characters:
 *    the call THROWS (`POLICY_INPUT_TOO_LONG`) instead of answering "no match",
 *    so over-long input cannot walk past a DENY rule.
 *  - Every regex and every glob list runs under the request's pattern time
 *    budget (`runWithinPatternBudget`) and throws the same way on timeout.
 *  - Unknown matcher keys are ignored (forward-compat).
 */
export function matchesCapabilityTarget(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget = createPatternBudget(),
): boolean {
  switch (input.capabilityClass) {
    case CapabilityClass.FILESYSTEM:
      return matchesFilesystem(matcher, input, budget);
    case CapabilityClass.PROCESS:
      return matchesProcess(matcher, input, budget);
    case CapabilityClass.BROWSER:
      return matchesBrowser(matcher, input, budget);
    case CapabilityClass.SCREEN:
      return matchesScreen(matcher, input, budget);
    case CapabilityClass.CLIPBOARD:
      return matchesClipboard(matcher, input, budget);
    case CapabilityClass.APPLICATION:
      return matchesApplication(matcher, input, budget);
    case CapabilityClass.AUDIO:
      return matchesAudio(matcher, input, budget);
    default:
      return matchesGeneric(matcher, input, budget);
  }
}

function matchesFilesystem(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  const path = readString(input.targetDescriptor, 'path');
  if (path === undefined) {
    return matchesGeneric(matcher, input, budget);
  }
  const denyGlobs = readStringArray(matcher, 'pathDenyGlob');
  if (denyGlobs !== undefined && globMatchesAny(denyGlobs, path, budget)) {
    return true;
  }
  const allowGlobs = readStringArray(matcher, 'pathGlob');
  if (allowGlobs !== undefined) {
    return globMatchesAny(allowGlobs, path, budget);
  }
  if (matcher['payloadFlag'] !== undefined) {
    const flagName = String(matcher['payloadFlag']);
    return Boolean(readUnknown(input.payload as Record<string, unknown>, flagName));
  }
  return matchesGeneric(matcher, input, budget);
}

function matchesProcess(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['pidRange'] !== undefined) {
    const range = matcher['pidRange'] as [number, number];
    const pid = readNumber(input.targetDescriptor, 'pid');
    if (pid === undefined || pid < range[0] || pid > range[1]) {
      return false;
    }
    return true;
  }
  if (matcher['binaryNameRegex'] !== undefined) {
    const binary =
      readString(input.targetDescriptor, 'binaryName') ??
      readString(input.targetDescriptor, 'binary') ??
      readString(input.targetDescriptor, 'command');
    return binary === undefined
      ? false
      : safeRegexTest(String(matcher['binaryNameRegex']), binary, budget);
  }
  if (matcher['managedByAgent'] === true) {
    return Boolean(input.targetDescriptor['managedByAgent']);
  }
  if (matcher['uidMatchesCurrentUser'] === true) {
    // The CLI provides this boolean at proposal time. An explicit false is
    // always foreign. A missing flag is foreign too, unless the target is one
    // the agent itself launched (managedByAgent) or a registered shell job
    // (jobId): those have a known owner, so a job's owner must be able to
    // stop it rather than hit a rule meant for other users' processes.
    const uid = input.targetDescriptor['uidMatchesCurrentUser'];
    if (uid === true) {
      return false;
    }
    if (uid === false) {
      return true;
    }
    const ownedJob =
      input.targetDescriptor['managedByAgent'] === true ||
      typeof input.targetDescriptor['jobId'] === 'string';
    return !ownedJob;
  }
  return matchesGeneric(matcher, input, budget);
}

function matchesBrowser(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  const url = readString(input.targetDescriptor, 'url');
  if (url === undefined) {
    return matchesGeneric(matcher, input, budget);
  }
  const denyGlobs = readStringArray(matcher, 'urlDenyGlob');
  if (denyGlobs !== undefined && globMatchesAny(denyGlobs, url, budget)) {
    return true;
  }
  const allowGlobs = readStringArray(matcher, 'urlGlob');
  if (allowGlobs !== undefined && !globMatchesAny(allowGlobs, url, budget)) {
    return false;
  }
  return matcher['urlPathRegex'] !== undefined
    ? safeRegexTest(String(matcher['urlPathRegex']), url, budget)
    : matchesGeneric(matcher, input, budget);
}

function matchesScreen(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['activeAppDenyRegex'] !== undefined) {
    const app = readString(input.targetDescriptor, 'activeApp');
    return app === undefined
      ? false
      : safeRegexTest(String(matcher['activeAppDenyRegex']), app, budget);
  }
  return matcher['payloadHasRegion'] === true
    ? input.payload['regionDimensions'] !== undefined
    : matchesGeneric(matcher, input, budget);
}

function matchesClipboard(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['payloadFlag'] !== undefined) {
    const flag = String(matcher['payloadFlag']);
    return Boolean(readUnknown(input.payload, flag));
  }
  return matchesGeneric(matcher, input, budget);
}

function matchesApplication(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['binaryNameRegex'] !== undefined) {
    const binary = readString(input.targetDescriptor, 'binaryName');
    return (
      binary !== undefined && safeRegexTest(String(matcher['binaryNameRegex']), binary, budget)
    );
  }
  if (matcher['windowTitleRegex'] !== undefined) {
    const title =
      readString(input.targetDescriptor, 'windowTitleRegex') ??
      readString(input.targetDescriptor, 'windowTitle');
    // Missing titles fail closed, including mandatory keystroke operations.
    return title !== undefined && safeRegexTest(String(matcher['windowTitleRegex']), title, budget);
  }
  return matchesGeneric(matcher, input, budget);
}

function matchesAudio(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['routesToCloud'] === true) {
    return input.payload['routeToCloud'] === true;
  }
  if (matcher['sourcePathGlob'] !== undefined) {
    const path = readString(input.targetDescriptor, 'path');
    if (path === undefined) {
      return false;
    }
    const globs = matcher['sourcePathGlob'] as string[];
    return globMatchesAny(globs, path, budget);
  }
  return matchesGeneric(matcher, input, budget);
}

function matchesGeneric(
  matcher: Record<string, unknown>,
  input: RiskAssessmentInput,
  budget: PatternBudget,
): boolean {
  if (matcher['contentRegex'] !== undefined) {
    const haystack = `${JSON.stringify(input.targetDescriptor)}${JSON.stringify(input.payload)}`;
    return safeRegexTest(String(matcher['contentRegex']), haystack, budget);
  }
  if (matcher['recipientDomainRegex'] !== undefined) {
    const domain = readString(input.payload, 'recipientDomain');
    return domain === undefined
      ? false
      : safeRegexTest(String(matcher['recipientDomainRegex']), domain, budget);
  }
  // No matcher keys — treat as catch-all match
  return Object.keys(matcher).length === 0;
}

function readUnknown(o: Record<string, unknown>, key: string): unknown {
  const entry = Object.entries(o).find(([k]) => k === key);
  return entry?.[1];
}

function readString(o: Record<string, unknown>, key: string): string | undefined {
  const v = readUnknown(o, key);
  return typeof v === 'string' ? v : undefined;
}

function readNumber(o: Record<string, unknown>, key: string): number | undefined {
  const v = readUnknown(o, key);
  return typeof v === 'number' ? v : undefined;
}

function readStringArray(o: Record<string, unknown>, key: string): string[] | undefined {
  const v = readUnknown(o, key);
  return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined;
}

/** One bounded run for the whole list; a glob that does not compile is left out. */
function globMatchesAny(globs: string[], value: string, budget: PatternBudget): boolean {
  const usable = globs.filter((glob) => isUsableGlob(glob));
  return (
    usable.length > 0 &&
    runWithinPatternBudget(budget, () =>
      usable.some((glob) => picomatch.isMatch(value, glob, POLICY_GLOB_OPTIONS)),
    )
  );
}

function isUsableGlob(glob: string): boolean {
  try {
    picomatch.makeRe(glob, POLICY_GLOB_OPTIONS);
    return true;
  } catch (error) {
    logger.warn(`Bad glob "${glob}": ${error instanceof Error ? error.message : 'unknown'}`);
    return false;
  }
}

function safeRegexTest(pattern: string, value: string, budget: PatternBudget): boolean {
  const compiled = compileMatcherRegex(pattern);
  if (compiled === null) return false;
  // Outside any try on purpose: a refusal must not read as "no match".
  assertPolicyInputCheckable(pattern, value);
  // Any error of the run propagates: a run that did not finish is never "no match".
  return runWithinPatternBudget(budget, () => compiled.test(value));
}

function compileMatcherRegex(pattern: string): RegExp | null {
  try {
    // eslint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(pattern);
  } catch (error) {
    logger.warn(`Bad regex "${pattern}": ${error instanceof Error ? error.message : 'unknown'}`);
    return null;
  }
}
