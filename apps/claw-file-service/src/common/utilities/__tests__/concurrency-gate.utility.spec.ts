import { describe, expect, it } from 'vitest';
import { ConcurrencyGate } from '../concurrency-gate.utility';

describe('ConcurrencyGate', () => {
  it('lets in as many as it has places and refuses the next without waiting', () => {
    const gate = new ConcurrencyGate(2);
    const first = gate.tryEnter();
    const second = gate.tryEnter();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(gate.active).toBe(2);
    expect(gate.tryEnter()).toBeNull();
    expect(gate.active).toBe(2);
  });

  it('gives a place back once, however many times the leaver is called', () => {
    const gate = new ConcurrencyGate(1);
    const leave = gate.tryEnter();
    leave?.();
    leave?.();
    expect(gate.active).toBe(0);
    expect(gate.tryEnter()).not.toBeNull();
    expect(gate.active).toBe(1);
  });

  it('a freed place is taken again', () => {
    const gate = new ConcurrencyGate(1);
    gate.tryEnter()?.();
    expect(gate.tryEnter()).not.toBeNull();
  });
});
