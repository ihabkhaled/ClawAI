import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type PaygWalletFigures } from '../../types/entitlements.types';
import { toPaygWalletFigures } from '../payg-wallet-figures.utility';

const CEILING = 150_000;

describe('toPaygWalletFigures', () => {
  it('carries the allowance still free, the purchased credit and the turn ceiling as integers', () => {
    expect(
      toPaygWalletFigures(
        { grantMicroUsd: 400_000n, purchasedMicroUsd: 5n, reservedMicroUsd: 100_000n },
        CEILING,
      ),
    ).toEqual({
      grantAvailableMicroUsd: 300_000,
      purchasedMicroUsd: 5,
      turnCeilingMicroUsd: CEILING,
    });
  });

  it('stays null for a null wallet: the payload then omits the ceiling too', () => {
    expect(toPaygWalletFigures(undefined, CEILING)).toBeNull();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'is null when the ceiling %s is not a positive safe integer',
    (ceiling) => {
      expect(
        toPaygWalletFigures(
          { grantMicroUsd: 1n, purchasedMicroUsd: 1n, reservedMicroUsd: 0n },
          ceiling,
        ),
      ).toBeNull();
    },
  );

  it('is null when a bucket is not a safe integer', () => {
    expect(
      toPaygWalletFigures(
        {
          grantMicroUsd: BigInt(Number.MAX_SAFE_INTEGER) + 1n,
          purchasedMicroUsd: 0n,
          reservedMicroUsd: 0n,
        },
        CEILING,
      ),
    ).toBeNull();
  });
});

// auth-service does not depend on @claw/shared-entitlements, which holds the consumer-side mirror of this
// payload. The spec reads that file so the two cannot drift silently (rule 14).
describe('paygWallet contract with @claw/shared-entitlements', () => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed repository path
  const mirror = readFileSync(
    join(__dirname, '../../../../../../../packages/shared-entitlements/src/types.ts'),
    'utf8',
  );

  it('names every field auth sends, with the same type, and the ceiling stays optional for old auth', () => {
    const sent: Record<keyof PaygWalletFigures, true> = {
      grantAvailableMicroUsd: true,
      purchasedMicroUsd: true,
      turnCeilingMicroUsd: true,
    };
    const block = /paygWallet\?: \{([\s\S]*?)\} \| null;/.exec(mirror)?.[1] ?? '';
    const fields = [...block.matchAll(/^\s*(\w+)(\??): (\w+);/gm)].map((m) => ({
      name: m[1],
      optional: m[2] === '?',
      type: m[3],
    }));
    expect(fields.map((f) => f.name).sort()).toEqual(Object.keys(sent).sort());
    expect(fields.every((f) => f.type === 'number')).toBe(true);
    expect(fields.find((f) => f.name === 'turnCeilingMicroUsd')?.optional).toBe(true);
  });
});
