import { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { CreateMessageDto } from '../dto/create-message.dto';
import type { MessageQuote } from '../types/message-quote.types';
import type { ResearchRunResponse } from '../types/research.types';
import type { SentMessageDto } from '../types/sent-message.types';
import type { UserMessageMetadata } from '../types/user-message-metadata.types';
import { currentAppLanguage } from './app-language.utility';

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** `{ clientIntent }` when one was sent; shared by the ordinary send and the Runtime V2 start. */
export function clientIntentField(clientIntent: string | undefined): UserMessageMetadata {
  return nonEmptyString(clientIntent) ? { clientIntent } : {};
}

function quoteAndIntentFields(
  dto: CreateMessageDto,
  quotes: MessageQuote[] | undefined,
): UserMessageMetadata {
  return {
    ...(quotes !== undefined && quotes.length > 0 ? { quotes } : {}),
    ...(dto.questionAnswers === undefined ? {} : { questionAnswers: dto.questionAnswers }),
    ...clientIntentField(dto.clientIntent),
  };
}

function attachmentFields(dto: CreateMessageDto): UserMessageMetadata {
  const { fileIds, maskFileId } = dto;
  const withFiles = fileIds !== undefined && fileIds.length > 0 ? { fileIds } : {};
  // A mask only means something next to the file it was drawn on.
  const withMask = maskFileId !== undefined && 'fileIds' in withFiles ? { maskFileId } : {};
  return { ...withFiles, ...withMask };
}

function archiveFields({ answersArchivePassword }: SentMessageDto): UserMessageMetadata {
  return answersArchivePassword === true ? { answersArchivePassword } : {};
}

function presentationFields(dto: CreateMessageDto): UserMessageMetadata {
  return {
    ...(nonEmptyString(dto.modelDisplayName) ? { modelDisplayName: dto.modelDisplayName } : {}),
    ...(dto.contextSaveMode === undefined ? {} : { contextSaveMode: dto.contextSaveMode }),
    ...(dto.pluginRefs !== undefined && dto.pluginRefs.length > 0
      ? { pluginRefs: dto.pluginRefs }
      : {}),
    ...(dto.platformCards === true ? { platformCards: true } : {}),
    ...researchChoiceFields(dto),
  };
}

/** The research choice as stored on the user message; NONE and absent store nothing. */
export function researchChoiceFields(
  dto: Pick<CreateMessageDto, 'researchMode' | 'researchProviderId'>,
): UserMessageMetadata {
  if (dto.researchMode === undefined || dto.researchMode === ResearchMode.NONE) {
    return {};
  }
  return {
    researchMode: dto.researchMode,
    ...(nonEmptyString(dto.researchProviderId)
      ? { researchProviderId: dto.researchProviderId }
      : {}),
  };
}

function researchField(researchRun: ResearchRunResponse | null): UserMessageMetadata {
  return researchRun === null
    ? {}
    : {
        research: {
          runId: researchRun.id,
          mode: researchRun.workflow,
          bundle: researchRun.bundle,
        },
      };
}

/** For a message that is answered outside the request that sent it. */
export function appLanguageField(): { appLanguage?: string } {
  const appLanguage = currentAppLanguage();
  return appLanguage === undefined ? {} : { appLanguage };
}

/**
 * The `metadata` stored on a USER message: quotes, intent, attachments, display
 * name, save mode, plugin mentions, the research run and the app's language. Undefined when none of
 * them is present.
 */
export function buildUserMessageMetadata(
  dto: SentMessageDto,
  researchRun: ResearchRunResponse | null,
  quotes?: MessageQuote[],
): UserMessageMetadata | undefined {
  const metadata: UserMessageMetadata = {
    ...quoteAndIntentFields(dto, quotes),
    ...attachmentFields(dto),
    ...archiveFields(dto),
    ...presentationFields(dto),
    ...researchField(researchRun),
    ...appLanguageField(),
  };
  return Object.keys(metadata).length === 0 ? undefined : metadata;
}
