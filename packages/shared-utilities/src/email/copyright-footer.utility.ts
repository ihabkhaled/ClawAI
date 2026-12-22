import {
  COPYRIGHT_NOTICE,
  COPYRIGHT_RIGHTS_RESERVED_EN,
  COPYRIGHT_URL,
} from '@claw/shared-constants';

import { type EmailMessage } from './email.types';

/**
 * Adds the ClawAI copyright footer to a message that does not already carry it. It sits in the one
 * transport, so a new mail cannot be sent without it. A template that writes its own translated
 * footer (the account emails) already contains the holder's line and is left as it is.
 */
export function withCopyrightFooter(message: EmailMessage): EmailMessage {
  const line = `${COPYRIGHT_NOTICE} ${COPYRIGHT_RIGHTS_RESERVED_EN}`;
  const footer = `<p dir="ltr" style="margin:16px 0 0;font-size:12px"><a href="${COPYRIGHT_URL}">${line}</a></p>`;
  return {
    ...message,
    text: message.text.includes(COPYRIGHT_NOTICE)
      ? message.text
      : `${message.text}\n\n${line}\n${COPYRIGHT_URL}`,
    html: message.html.includes(COPYRIGHT_NOTICE)
      ? message.html
      : insertAtBodyEnd(message.html, footer),
  };
}

function insertAtBodyEnd(html: string, footer: string): string {
  const bodyEnd = html.lastIndexOf('</body>');
  const at = bodyEnd === -1 ? html.length : bodyEnd;
  return `${html.slice(0, at)}${footer}${html.slice(at)}`;
}
