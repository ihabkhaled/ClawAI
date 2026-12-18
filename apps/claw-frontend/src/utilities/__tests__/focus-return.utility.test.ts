import { afterEach, describe, expect, it } from 'vitest';

import { restoreFocusTo } from '@/utilities/focus-return.utility';

// Waits the same frame-then-macrotask the utility uses, queued after it, so the order is fixed. A fixed
// 60 ms sleep raced the animation frame on a loaded CI runner (failed on main 2026-12-18).
const settle = () =>
  new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });

describe('restoreFocusTo', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('focuses the remembered element once focus fell to body', async () => {
    document.body.innerHTML = '<button id="opener">Open</button>';
    const opener = document.getElementById('opener');

    restoreFocusTo(opener);
    await settle();

    expect(document.activeElement).toBe(opener);
  });

  it('does nothing for a null target', async () => {
    restoreFocusTo(null);
    await settle();

    expect(document.activeElement).toBe(document.body);
  });

  it('skips an element that left the document', async () => {
    document.body.innerHTML = '<button id="gone">Gone</button>';
    const gone = document.getElementById('gone');
    gone?.remove();

    restoreFocusTo(gone);
    await settle();

    expect(document.activeElement).toBe(document.body);
  });

  it('does not steal focus the user moved elsewhere', async () => {
    document.body.innerHTML = '<button id="a">A</button><input id="b" />';
    const a = document.getElementById('a');
    const b = document.getElementById('b');

    restoreFocusTo(a);
    b?.focus();
    await settle();

    expect(document.activeElement).toBe(b);
  });
});
