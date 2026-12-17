// Unit tests of the architecture rules, on Oxlint's own RuleTester. Run with `node --test`.
// Each rule must fire on invalid code and stay silent on valid code.
import { describe, it } from 'node:test';

import { RuleTester } from 'oxlint/plugins-dev';

import controllerNoLogic from '../rules/controller-no-logic.mjs';
import noCrossService from '../rules/no-cross-service-internal-imports.mjs';
import noProcessEnv from '../rules/no-process-env-outside-config.mjs';
import repositoryNoThrow from '../rules/repository-no-throw.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester();

ruleTester.run('no-cross-service-internal-imports', noCrossService, {
  valid: [
    {
      filename: 'apps/claw-chat-service/src/x.service.ts',
      code: `import { A } from '@claw/shared-types';`,
    },
    {
      filename: 'apps/claw-chat-service/src/x.service.ts',
      code: `import { B } from './local.js';`,
    },
  ],
  invalid: [
    {
      filename: 'apps/claw-chat-service/src/x.service.ts',
      code: `import { X } from '../../claw-auth-service/src/thing.js';`,
      errors: [{ messageId: 'crossService' }],
    },
  ],
});

ruleTester.run('controller-no-logic', controllerNoLogic, {
  valid: [
    {
      filename: 'apps/claw-auth-service/src/auth.controller.ts',
      code: `class C { login(dto) { return this.svc.login(dto); } }`,
    },
  ],
  invalid: [
    {
      filename: 'apps/claw-auth-service/src/auth.controller.ts',
      code: `class C { m() { try { return 1; } catch (e) { return 2; } } }`,
      errors: [{ messageId: 'noTry' }],
    },
    {
      filename: 'apps/claw-auth-service/src/auth.controller.ts',
      code: `class C { m() { throw new Error('x'); } }`,
      errors: [{ messageId: 'noThrow' }],
    },
    {
      filename: 'apps/claw-auth-service/src/auth.controller.ts',
      code: `class C { m() { const a = 1; const b = 2; const c = 3; const d = 4; return d; } }`,
      errors: [{ messageId: 'tooLong' }],
    },
  ],
});

ruleTester.run('repository-no-throw', repositoryNoThrow, {
  valid: [
    {
      filename: 'apps/claw-chat-service/src/x.repository.ts',
      code: `class R { find() { return null; } }`,
    },
  ],
  invalid: [
    {
      filename: 'apps/claw-chat-service/src/x.repository.ts',
      code: `class R { find() { throw new Error('nope'); } }`,
      errors: [{ messageId: 'noThrow' }],
    },
  ],
});

ruleTester.run('no-process-env-outside-config', noProcessEnv, {
  valid: [
    {
      filename: 'apps/claw-chat-service/src/app.config.ts',
      code: `const x = process.env.FOO;`,
    },
    {
      filename: 'apps/claw-chat-service/src/x.service.ts',
      code: `const x = AppConfig.get().FOO;`,
    },
  ],
  invalid: [
    {
      filename: 'apps/claw-chat-service/src/x.service.ts',
      code: `const x = process.env.FOO;`,
      errors: [{ messageId: 'noProcessEnv' }],
    },
  ],
});
