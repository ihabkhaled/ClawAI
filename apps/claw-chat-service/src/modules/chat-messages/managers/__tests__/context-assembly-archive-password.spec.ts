// Every lane reads history through `assemble`, so no password gets past it (ADR-312). Made-up password.

import { vi } from 'vitest';
import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { ContextAssemblyManager } from '../context-assembly.manager';

describe('ContextAssemblyManager and archive passwords', () => {
  it('gives the model a history with the password taken out', async () => {
    const manager = Object.create(ContextAssemblyManager.prototype) as ContextAssemblyManager;
    const prepare = vi.fn(async () => ({}));
    Reflect.set(manager, 'prepareContextAssembly', prepare);
    const messages = [
      {
        role: MessageRole.USER,
        content: 'unzip with password Made#up77',
        metadata: { fileIds: ['f1'] },
      },
    ] as unknown as ChatMessage[];

    await manager.assemble('u1', messages);

    expect(JSON.stringify(prepare.mock.calls)).not.toContain('Made#up77');
  });
});
