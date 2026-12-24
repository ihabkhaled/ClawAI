import { readFileSync } from 'node:fs';

import { AssistantModelRole, RouterProvider } from '../../../generated/prisma';
import { ASSISTANT_MODEL_SEED_ENTRIES } from '../constants/assistant-model-seed.constants';
import { replaceAssistantModelsSchema } from '../dto/replace-assistant-models.dto';

describe('assistant model seed', () => {
  // Found on the local stack (fin-live-jobs): DEEP_RESEARCH_WRITER seeds timeoutMs 180000 but the replace route capped it at
  // 120000, so the admin list could not be saved unchanged. Every seeded role must pass the route's own schema.
  it('every seeded role passes the admin replace schema unchanged', () => {
    const roles = new Set(ASSISTANT_MODEL_SEED_ENTRIES.map((entry) => entry.role));
    for (const role of roles) {
      const entries = ASSISTANT_MODEL_SEED_ENTRIES.filter((entry) => entry.role === role).map(
        ({ provider, modelAlias, timeoutMs, maxTokens }) => ({
          provider,
          modelAlias,
          enabled: true,
          timeoutMs,
          maxTokens,
        }),
      );
      const parsed = replaceAssistantModelsSchema.safeParse({ entries });
      expect({ role, ok: parsed.success }).toEqual({ role, ok: true });
    }
  });

  it('seeds a Deep research writer fallback that works without an Ollama Cloud key', () => {
    const writers = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (entry) => entry.role === AssistantModelRole.DEEP_RESEARCH_WRITER,
    );
    expect(writers.map((entry) => entry.order)).toEqual([1, 2, 3, 4]);
    expect(new Set(writers.map((entry) => entry.provider))).toEqual(
      new Set([RouterProvider.OLLAMA_CLOUD, RouterProvider.GEMINI]),
    );
  });

  it('orders the research gate candidates uniquely and contiguously from 1', () => {
    const orders = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (entry) => entry.role === AssistantModelRole.RESEARCH_GATE,
    ).map((entry) => entry.order);

    expect(new Set(orders).size).toBe(orders.length);
    expect([...orders].sort((a, b) => a - b)).toEqual(
      Array.from({ length: orders.length }, (_, index) => index + 1),
    );
  });

  // The gate fails closed: a candidate it cannot reach answers "no web". A
  // local model first on a production box that runs no local Ollama therefore
  // does not fail loudly, it silently turns automatic research off.
  it('tries a cloud model before the local one', () => {
    const gate = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (entry) => entry.role === AssistantModelRole.RESEARCH_GATE,
    ).sort((left, right) => left.order - right.order);

    expect(gate[0]?.provider).toBe(RouterProvider.OLLAMA_CLOUD);

    const firstLocal = gate.findIndex((entry) => entry.provider === RouterProvider.OLLAMA);
    const firstCloud = gate.findIndex((entry) => entry.provider === RouterProvider.OLLAMA_CLOUD);
    expect(firstCloud).toBeLessThan(firstLocal);
  });

  // It runs before EVERY reply, including the ones that need nothing, so its
  // budget is paid on messages that gain nothing from it.
  it('keeps every research-gate candidate cheap', () => {
    for (const entry of ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (candidate) => candidate.role === AssistantModelRole.RESEARCH_GATE,
    )) {
      expect(entry.maxTokens).toBeLessThanOrEqual(128);
      expect(entry.timeoutMs).toBeLessThanOrEqual(10_000);
    }
  });

  // A file is a whole document: a gate-sized budget would cut every file off.
  // Hosted first, because production runs no local Ollama.
  it('gives file writers a document-sized budget, hosted models first', () => {
    const writers = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (candidate) => candidate.role === AssistantModelRole.FILE_WRITER,
    );
    expect(writers.length).toBeGreaterThanOrEqual(2);
    expect(writers[0]?.provider).toBe(RouterProvider.OLLAMA_CLOUD);
    for (const entry of writers) {
      expect(entry.maxTokens).toBeGreaterThanOrEqual(4_096);
    }
  });

  // The order is measured, not guessed: each of these wrote 100/100 files in
  // the F4 matrix, fastest first (docs/09-testing/file-model-matrix.md,
  // ADR-111). The previous list led with gpt-oss:120b (94/100) and had
  // glm-5.3 second, which is not exposed and could never run as a fallback.
  // Changing this list means re-running the matrix.
  it('seeds the file writers the matrix measured at 100/100, fastest first', () => {
    const writers = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (candidate) => candidate.role === AssistantModelRole.FILE_WRITER,
    );

    expect(writers.map((entry) => entry.modelAlias)).toEqual([
      'gemma4:31b',
      'qwen3.5:397b',
      'glm-5.1',
    ]);
    expect(writers.map((entry) => entry.order)).toEqual([1, 2, 3]);
  });

  // ADR-120 batch 5: a lane that cannot see gets a helper's description. Gemini
  // first because it is the connector a typical install has; both are hosted
  // vision models, and the budget is a description's, not a document's.
  it('seeds a bounded vision helper, Gemini first then OpenAI', () => {
    const helpers = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (candidate) => candidate.role === AssistantModelRole.VISION_HELPER,
    );

    expect(helpers.map((entry) => [entry.order, entry.provider, entry.modelAlias])).toEqual([
      [1, RouterProvider.GEMINI, 'gemini-2.5-flash'],
      [2, RouterProvider.OPENAI, 'gpt-4.1-mini'],
    ]);
    for (const entry of helpers) {
      expect(entry.maxTokens).toBeLessThanOrEqual(2_048);
      expect(entry.timeoutMs).toBeLessThanOrEqual(60_000);
    }
  });

  // A new enum value is a Postgres ALTER TYPE; without the migration every
  // replica's boot seed fails on an unknown enum label.
  it('ships the migration that adds the VISION_HELPER role', () => {
    const sql = readFileSync(
      'prisma/migrations/20260925150000_add_vision_helper_role/migration.sql',
      'utf8',
    );
    expect(sql).toContain(
      `ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'VISION_HELPER'`,
    );
  });

  // 2026-12-24: "Read aloud" defaults to the AUDIO_AUTO speech list, so the role is not seeded; an
  // administrator's own rows decide when there are any.
  it('does not seed the TTS voice: an empty role means the speech list', () => {
    const voices = ASSISTANT_MODEL_SEED_ENTRIES.filter(
      (candidate) => candidate.role === AssistantModelRole.TTS_VOICE,
    );

    expect(voices).toEqual([]);
  });

  it('ships the migration that empties the old seeded TTS voice rows and nothing else', () => {
    const sql = readFileSync(
      'prisma/migrations/20261224180000_tts_voice_default_to_speech_chain/migration.sql',
      'utf8',
    );

    expect(sql).toContain(`DELETE FROM "assistant_models"`);
    expect(sql).toContain(`'gemini-3.8-flash-lite-tts'`);
    expect(sql).toContain(`'tts-1'`);
    expect(sql).toContain(`= 2`);
    expect(sql).not.toContain('DROP');
  });

  it('ships the migration that adds the TTS_VOICE role', () => {
    const sql = readFileSync(
      'prisma/migrations/20260925230000_add_tts_voice_role/migration.sql',
      'utf8',
    );
    expect(sql).toContain(`ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'TTS_VOICE'`);
  });

  // Deep research roles: only models whose price the catalog holds, Gemini only (the roles dial Gemini and Ollama Cloud).
  it('seeds cheap priced Gemini models for the research planner and notes', () => {
    for (const role of [AssistantModelRole.RESEARCH_PLANNER, AssistantModelRole.RESEARCH_NOTES]) {
      const rows = ASSISTANT_MODEL_SEED_ENTRIES.filter((candidate) => candidate.role === role);
      expect(rows.map((entry) => [entry.order, entry.provider, entry.modelAlias])).toEqual([
        [1, RouterProvider.GEMINI, 'gemini-3.1-flash-lite'],
        [2, RouterProvider.GEMINI, 'gemini-2.5-flash'],
      ]);
      for (const entry of rows) {
        expect(entry.maxTokens).toBeLessThanOrEqual(2_048);
        expect(entry.timeoutMs).toBeLessThanOrEqual(60_000);
      }
    }
  });

  it('ships the migration that adds the planner and notes roles', () => {
    const sql = readFileSync(
      'prisma/migrations/20261217120000_assistant_roles_research_planner_notes/migration.sql',
      'utf8',
    );
    expect(sql).toContain(`ADD VALUE IF NOT EXISTS 'RESEARCH_PLANNER'`);
    expect(sql).toContain(`ADD VALUE IF NOT EXISTS 'RESEARCH_NOTES'`);
  });
});
