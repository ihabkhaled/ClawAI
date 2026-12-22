import { COPYRIGHT_NOTICE, COPYRIGHT_URL } from '@claw/shared-constants';
import { describe, expect, it } from 'vitest';

import { withCopyrightFooter } from '../copyright-footer.utility';

const base = { from: 'a@example.test', to: 'b@example.test', subject: 's' };

describe('withCopyrightFooter', () => {
  it('adds the notice and the claw-ai.co link to the text and the HTML', () => {
    const result = withCopyrightFooter({ ...base, text: 'hello', html: '<p>hello</p>' });

    expect(result.text).toContain(`hello\n\n${COPYRIGHT_NOTICE} All rights reserved.`);
    expect(result.text).toContain(COPYRIGHT_URL);
    expect(result.html).toContain(`<a href="${COPYRIGHT_URL}">${COPYRIGHT_NOTICE}`);
  });

  it('keeps the footer inside the body of a whole HTML document', () => {
    const result = withCopyrightFooter({
      ...base,
      text: 't',
      html: '<html><body><p>hi</p></body></html>',
    });

    expect(result.html.indexOf(COPYRIGHT_NOTICE)).toBeLessThan(result.html.indexOf('</body>'));
    expect(result.html.endsWith('</body></html>')).toBe(true);
  });

  it('leaves a message that already carries the notice as it is', () => {
    const message = { ...base, text: COPYRIGHT_NOTICE, html: `<p>${COPYRIGHT_NOTICE}</p>` };

    expect(withCopyrightFooter(message)).toEqual(message);
  });
});
