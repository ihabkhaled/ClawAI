// Lets plain Node run the product's TypeScript utilities: a relative import with no extension gets
// `.ts`, and a package that is not found from where a file sits (a copy of the sources kept outside
// this repository, to compare against) is looked up from the live service.
import { URL } from 'node:url';
import { registerHooks } from 'node:module';

const serviceUrl = new URL('../../../apps/claw-live-service/package.json', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const relative = specifier.startsWith('.');
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      try {
        return relative
          ? nextResolve(`${specifier}.ts`, context)
          : nextResolve(specifier, { ...context, parentURL: serviceUrl });
      } catch {
        throw error;
      }
    }
  },
});
