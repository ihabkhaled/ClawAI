export type { EmailAttachment, EmailMessage, EmailTransport, SmtpConfig } from './email.types';
export {
  buildSmtpTransportOptions,
  createSmtpEmailTransport,
  isSmtpReachable,
} from './smtp-email.utility';
