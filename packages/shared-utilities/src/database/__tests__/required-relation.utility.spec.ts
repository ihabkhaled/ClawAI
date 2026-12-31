import { describe, expect, it } from 'vitest';

import { withRelation } from '../required-relation.utility';

type Row = { id: string; owner?: { name: string } | null };

describe('withRelation', () => {
  it('answers a copy of the row with the loaded relation', () => {
    const row: Row = { id: 'a', owner: { name: 'n' } };

    const result = withRelation(row, 'owner');

    expect(result).toEqual(row);
    expect(result).not.toBe(row);
    expect(result.owner).toBe(row.owner);
  });

  it.each<Row>([{ id: 'a' }, { id: 'a', owner: null }, { id: 'a', owner: undefined }])(
    'throws when the relation was not loaded (%j)',
    (row) => {
      expect(() => withRelation(row, 'owner')).toThrow('Required relation "owner" was not loaded');
    },
  );
});
