import type { ViteUserConfig } from 'vitest/config';

export interface NodePresetOptions {
  root?: string;
  aliases?: Record<string, string>;
  setupFiles?: string[];
  coverage: {
    thresholds: { branches: number; functions: number; lines: number; statements: number };
    excludeAlso?: string[];
  };
}

export function nodePreset(options: NodePresetOptions): ViteUserConfig;
