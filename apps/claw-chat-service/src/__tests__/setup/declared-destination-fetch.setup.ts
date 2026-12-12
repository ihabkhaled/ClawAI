import { vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

/**
 * Unit specs of the provider code talk to fake hosts (`provider.example`, `ollama-cloud.invalid`,
 * a local server on 127.0.0.1) by replacing `globalThis.fetch`. A base URL an administrator typed is
 * pinned in production (`fetchDeclaredDestination`, ADR-283): it would resolve the real DNS and refuse
 * every private address, so those specs would never reach their fake. Here the pinned client is
 * replaced by whatever `fetch` the spec installed, read at call time.
 *
 * The pinning itself is proven by `declared-destination-fetch.utility.spec.ts`, which restores the
 * real module with `vi.mock(..., () => vi.importActual(...))`.
 */
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});
