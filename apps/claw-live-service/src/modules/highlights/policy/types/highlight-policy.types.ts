import type { HighlightPolicySettings } from '@claw/shared-types';

/** One cross-field rule the policy breaks. */
export type HighlightPolicyRuleIssue = {
  path: (string | number)[];
  message: string;
};

/** A `highlight_policy_versions` row; `config` is validated before anything reads it. */
export type StoredHighlightPolicyVersion = {
  version: number;
  config: unknown;
  note: string | null;
  createdBy: string | null;
  createdAt: Date;
};

export type NewHighlightPolicyVersion = {
  config: HighlightPolicySettings;
  note: string | null;
  createdBy: string;
  /** The version the editor started from; null skips the check (a rollback). */
  expectedActiveVersion: number | null;
};

export type HighlightPolicyWrite = {
  adminId: string;
  config: unknown;
  note: string | null;
  baseVersion: number;
};

export type HighlightPolicyRollback = {
  adminId: string;
  version: number;
};
