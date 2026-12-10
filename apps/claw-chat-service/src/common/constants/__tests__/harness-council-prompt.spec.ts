import { describe, expect, it } from 'vitest';

import { HARNESS_COUNCIL_SYSTEM_PROMPT } from '../harness-council.constants';
import { RESEARCH_PLANNER_SYSTEM_PROMPT } from '../research-gate.constants';

// 2026-11-29: on 55 small-talk, greeting, maths and translation messages in 15 low-resource languages the council
// researched 26 times (a member that did not recognise a word called it an "unfamiliar term" or a bare lyric line);
// with these three sentences it researched 6 times, and 59 of 59 lookups and 64 of 64 must-research messages still
// researched (decision harness against the running service). The sentences are what changed that, so a rewrite of the
// prompt must keep them.
describe('harness council prompt: small talk in a language the model knows poorly is not a lookup', () => {
  it('names unfamiliar NAMES, BRANDS and TECHNICAL terms, not any unfamiliar word', () => {
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain('unfamiliar names, brands and technical terms');
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).not.toContain('; unfamiliar terms;');
  });

  it('says a short greeting, thanks, wish, farewell or joke request is small talk, never a lyric to identify', () => {
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain(
      'A short greeting, thanks, wish, farewell or joke request is small talk in every language, including one you know poorly',
    );
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain('never a lyric or a quote to identify');
  });

  it('lists small talk in any language and explaining a short phrase under "not needed"', () => {
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain(
      'greetings, thanks and small talk in any language (not understanding a word of it is not a reason to research it)',
    );
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain(
      'summarising, translating or explaining text or a short phrase the user gave',
    );
  });

  it('keeps the rule that identifying a lyric, a quote or an error message always researches', () => {
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain(
      'Identifying a specific text or thing ALWAYS needs research',
    );
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain('even a bare line that looks like song lyrics');
  });
});

// 2026-12-10, owner: a yes-or-no remark the chat already answers must not search.
describe('research prompts: a yes-or-no remark the chat answers needs no web', () => {
  it('tells the council a yes-or-no question the chat answers needs no web', () => {
    expect(HARNESS_COUNCIL_SYSTEM_PROMPT).toContain(
      'A yes-or-no question, a check or a remark about something the conversation already answers',
    );
  });

  it('tells the planner the same', () => {
    expect(RESEARCH_PLANNER_SYSTEM_PROMPT).toContain(
      'A yes-or-no question, a check or a remark about something the conversation already answers is "answer"',
    );
  });
});
