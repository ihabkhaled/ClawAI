import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MemoryController } from '../memory.controller';
import { MemoryService } from '../../services/memory.service';

describe('MemoryController', () => {
  let controller: MemoryController;
  let serviceMock: {
    createFromUser: Mock;
    getMemories: Mock;
    getMemory: Mock;
    updateMemory: Mock;
    deleteMemory: Mock;
    toggleMemory: Mock;
  };

  beforeEach(async () => {
    serviceMock = {
      createFromUser: vi.fn(),
      getMemories: vi.fn(),
      getMemory: vi.fn(),
      updateMemory: vi.fn(),
      deleteMemory: vi.fn(),
      toggleMemory: vi.fn(),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MemoryController],
      providers: [{ provide: MemoryService, useValue: serviceMock }],
    }).compile();
    controller = module.get<MemoryController>(MemoryController);
  });

  const user = { id: 'u1', email: 'a@b', role: 'OPERATOR' };

  it('create forwards user.id and dto', async () => {
    serviceMock.createFromUser.mockResolvedValue({ id: 'm1' });
    await controller.create(user as never, { content: 'x', type: 'FACT' } as never);
    expect(serviceMock.createFromUser).toHaveBeenCalledWith('u1', { content: 'x', type: 'FACT' });
  });

  it('findAll forwards user.id and query', async () => {
    serviceMock.getMemories.mockResolvedValue({ data: [], meta: {} });
    await controller.findAll(user as never, { page: 1, limit: 20 } as never);
    expect(serviceMock.getMemories).toHaveBeenCalledWith('u1', { page: 1, limit: 20 });
  });

  it('findOne forwards id and user.id', async () => {
    await controller.findOne('m1', user as never);
    expect(serviceMock.getMemory).toHaveBeenCalledWith('m1', 'u1');
  });

  it('update forwards id, user.id, dto', async () => {
    await controller.update('m1', user as never, { content: 'new' } as never);
    expect(serviceMock.updateMemory).toHaveBeenCalledWith('m1', 'u1', { content: 'new' });
  });

  it('remove forwards id, user.id and confirm flag', async () => {
    await controller.remove('m1', user as never, 'FORGET');
    expect(serviceMock.deleteMemory).toHaveBeenCalledWith('m1', 'u1', true);
  });

  it('toggle forwards id and user.id', async () => {
    await controller.toggle('m1', user as never);
    expect(serviceMock.toggleMemory).toHaveBeenCalledWith('m1', 'u1');
  });
});
