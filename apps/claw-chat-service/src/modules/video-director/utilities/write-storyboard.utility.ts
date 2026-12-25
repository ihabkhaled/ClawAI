import { REPAIR_TRIES } from '../constants/video-director.constants';
import { DirectorFailure } from '../enums/director-failure.enum';
import type {
  DirectorComplete,
  DirectorLimits,
  DirectorRequest,
  DirectorResult,
  PromptPair,
  Storyboard,
  StoryboardAcceptance,
} from '../types/video-director.types';
import { buildEditPrompt, buildRepairPrompt, buildWritePrompt } from './director-prompt.utility';
import { contextOf, parseStoryboard } from './parse-storyboard.utility';
import {
  betterStoryboard,
  storyboardGaps,
  withoutRepeatedPictures,
} from './storyboard-gaps.utility';

async function ask(
  complete: DirectorComplete,
  prompt: PromptPair,
  limits: DirectorLimits,
): Promise<string | undefined> {
  try {
    return await complete({ ...prompt, maxOutputTokens: limits.maxOutputTokens });
  } catch {
    return undefined;
  }
}

async function run(
  request: DirectorRequest,
  limits: DirectorLimits,
  complete: DirectorComplete,
  first: PromptPair,
  accept: (storyboard: Storyboard) => StoryboardAcceptance,
): Promise<DirectorResult<Storyboard>> {
  const context = contextOf(request, limits);
  let prompt = first;
  let issues: string[] = [];
  // A storyboard that is usable but lacks something: kept in case the second answer is no better.
  let usable: Storyboard | undefined;
  for (let attempt = 0; attempt <= REPAIR_TRIES; attempt += 1) {
    const reply = await ask(complete, prompt, limits);
    if (reply === undefined) {
      return usable === undefined
        ? { ok: false, reason: DirectorFailure.UNAVAILABLE, issues }
        : { ok: true, storyboard: usable, repaired: false };
    }
    const outcome = parseStoryboard(request.kind, reply, context);
    if (outcome.ok) {
      const accepted = accept(outcome.storyboard);
      issues = accepted.issues;
      if (accepted.storyboard !== undefined) {
        const best =
          usable === undefined
            ? accepted.storyboard
            : betterStoryboard(usable, accepted.storyboard);
        if (issues.length === 0 || attempt === REPAIR_TRIES) {
          return { ok: true, storyboard: best, repaired: best !== usable && attempt > 0 };
        }
        usable = best;
      }
    } else if (outcome.refused && usable === undefined) {
      return { ok: false, reason: DirectorFailure.REFUSED, issues: [] };
    } else {
      issues = outcome.issues;
    }
    prompt = buildRepairPrompt(first, reply, issues);
  }
  return usable === undefined
    ? { ok: false, reason: DirectorFailure.INVALID, issues }
    : { ok: true, storyboard: usable, repaired: false };
}

/**
 * Writes a storyboard: one model call, and one repair call with the exact problems if the first is wrong or
 * lacks the asked voice. A valid storyboard is never lost for what it lacks.
 */
export function writeStoryboard(
  request: DirectorRequest,
  limits: DirectorLimits,
  complete: DirectorComplete,
): Promise<DirectorResult<Storyboard>> {
  return run(request, limits, complete, buildWritePrompt(request, limits), (storyboard) => ({
    storyboard: withoutRepeatedPictures(storyboard),
    issues: storyboardGaps(request, storyboard),
  }));
}

function itemsOf(storyboard: Storyboard): { id: string }[] {
  return 'shots' in storyboard ? storyboard.shots : storyboard.scenes;
}

/**
 * "Make scene 2 shorter". The model sees the whole storyboard, but only item `position` (from 1) is taken
 * from its answer; every other item is kept from the old storyboard and the whole is checked again.
 */
export function editStoryboardItem(
  request: DirectorRequest,
  limits: DirectorLimits,
  complete: DirectorComplete,
  current: Storyboard,
  position: number,
  instruction: string,
): Promise<DirectorResult<Storyboard>> {
  const items = itemsOf(current);
  if (!Number.isInteger(position) || position < 1 || position > items.length) {
    return Promise.resolve({
      ok: false,
      reason: DirectorFailure.INVALID,
      issues: [`there is no item ${position}`],
    });
  }
  const base = buildWritePrompt(request, limits);
  const first = buildEditPrompt(base, JSON.stringify(current), position, instruction, limits);
  const context = contextOf(request, limits);
  const key = 'shots' in current ? 'shots' : 'scenes';
  return run(request, limits, complete, first, (candidate) => {
    const after = itemsOf(candidate);
    const changed = after[position - 1];
    if (after.length !== items.length) {
      return { issues: ['the number of items must stay the same'] };
    }
    if (changed?.id !== items[position - 1]?.id)
      return { issues: ['the id of the item must stay'] };
    const merged = {
      ...current,
      [key]: items.map((old, index) => (index === position - 1 ? changed : old)),
    };
    const again = parseStoryboard(request.kind, JSON.stringify(merged), context);
    return again.ok ? { storyboard: again.storyboard, issues: [] } : { issues: again.issues };
  });
}
