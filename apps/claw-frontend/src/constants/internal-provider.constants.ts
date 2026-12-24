import { InternalProvider } from '@/enums/internal-provider.enum';

/** The word a reader sees for each platform-written provider (`chat.fileCard.toolsBadge`: "File tools"). */
export const INTERNAL_PROVIDER_LABEL_KEYS: Readonly<Record<InternalProvider, string>> = {
  [InternalProvider.Claw]: 'chat.fileCard.toolsBadge',
  [InternalProvider.FileGeneration]: 'chat.fileCard.toolsBadge',
};

/**
 * An exported transcript is a document that leaves the product, so it carries one stable English word
 * (see `thread-markdown.utility.ts`) and is not translated.
 */
export const INTERNAL_PROVIDER_EXPORT_LABELS: Readonly<Record<InternalProvider, string>> = {
  [InternalProvider.Claw]: 'File tools',
  [InternalProvider.FileGeneration]: 'File tools',
};
