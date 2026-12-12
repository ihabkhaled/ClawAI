/**
 * Applies method decorators to named methods of a class that was already declared. `RequirePermissions` and
 * its kin are `SetMetadata` decorators: called with the prototype, the key and the descriptor, they store
 * their metadata on the method exactly as `@RequirePermissions(...)` above it would.
 */
export function applyMethodDecorators(
  prototype: object,
  methods: readonly string[],
  decorators: readonly MethodDecorator[],
): void {
  for (const method of methods) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
    if (descriptor === undefined) {
      throw new Error(`Settings controller has no method "${method}"`);
    }
    for (const decorate of decorators) {
      decorate(prototype, method, descriptor);
    }
  }
}
