import { SetMetadata } from '@nestjs/common';

import { applyMethodDecorators } from '../apply-method-decorators.utility';

class Target {
  read(): string {
    return 'r';
  }

  write(): string {
    return 'w';
  }
}

describe('applyMethodDecorators', () => {
  it('stores each decorator on the named methods only', () => {
    applyMethodDecorators(Target.prototype, ['read'], [SetMetadata('perm', 'view')]);

    expect(Reflect.getMetadata('perm', Target.prototype.read)).toBe('view');
    expect(Reflect.getMetadata('perm', Target.prototype.write)).toBeUndefined();
  });

  it('applies several decorators to one method', () => {
    applyMethodDecorators(Target.prototype, ['write'], [SetMetadata('a', 1), SetMetadata('b', 2)]);

    expect(Reflect.getMetadata('a', Target.prototype.write)).toBe(1);
    expect(Reflect.getMetadata('b', Target.prototype.write)).toBe(2);
  });

  it('throws when the class has no such method, so a renamed method cannot silently lose its permission', () => {
    expect(() =>
      applyMethodDecorators(Target.prototype, ['missing'], [SetMetadata('perm', 'x')]),
    ).toThrow(/no method "missing"/u);
  });
});
