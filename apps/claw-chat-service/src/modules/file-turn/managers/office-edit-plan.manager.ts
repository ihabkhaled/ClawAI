import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { FileFormat, type FileOp } from '@claw/shared-types';

import { AttachmentInfoClient } from '../../chat-messages/clients/attachment-info.client';
import { PAYG_WORKFLOW_OFFICE_EDIT_PLAN } from '../../chat-messages/constants/payg.constants';
import type { WorkbookCells } from '../../chat-messages/types/workbook-cells.types';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import type { EditPlan, EditQuestion } from '../types/file-route.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import {
  buildChangeQuestion,
  parseChangeAnswer,
  questionFor,
} from '../utilities/office-edit-plan.utility';
import { removalQuestion } from '../utilities/deleted-lines.utility';
import { pastedDataFormat } from '../utilities/pasted-text.utility';
import { FileHelperModelManager } from './file-helper-model.manager';

/** Turns "change the total to 500" into the exact edits a program applies in place. */
@Injectable()
export class OfficeEditPlanManager {
  constructor(
    private readonly attachments: AttachmentInfoClient,
    private readonly helper: FileHelperModelManager,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  /**
   * Null when the file cannot be read or the request names no place in it: nothing is changed. For a
   * file no program edits, null means that its words are to change and a writer has to do it.
   */
  async plan(
    turn: FileTurn,
    ref: FileRef,
    target: FileFormat,
    others: readonly FileOp[] = [],
  ): Promise<EditPlan | null> {
    const { settings } = chatSettingsRegistry;
    const pasted = ref.text === undefined ? null : pastedDataFormat(ref.text);
    const format = pasted ?? ref.format ?? target;
    const cells = await this.cells(turn.userId, ref, format);
    const text = cells === null ? (ref.text ?? (await this.storedText(turn.userId, ref))) : '';
    if (cells === null && text.trim() === '') {
      return null;
    }
    const question: EditQuestion = {
      request: turn.request,
      format,
      target,
      others,
      text,
      ...(cells === null ? {} : { cells }),
      maxChars: readChatSetting(this.tunables, settings.fileEditPlanMaxChars),
    };
    const { prompt, parse } = questionFor(question);
    const call = {
      workflow: PAYG_WORKFLOW_OFFICE_EDIT_PLAN,
      maxOutputTokens: readChatSetting(this.tunables, settings.fileEditPlanMinOutputTokens),
    };
    const part = `${ref.fileId ?? ref.handle}:${target}`;
    const plan = await this.helper.ask(turn, { ...call, part, prompt, parse });
    if (plan?.kind !== 'OFFICE' || plan.removed === undefined) {
      return plan;
    }
    const look = removalQuestion(turn.request, plan.removed);
    const isAsked = await this.helper.ask(turn, { ...call, part: `${part}:removal`, ...look });
    // Nobody sure that this is what was meant: nothing goes.
    return isAsked === true ? plan : null;
  }

  /**
   * Does the request ask for other words in the file, or something new made of it, besides what a
   * program does to it? Asked only where the reading of the request leaves that open. Null when
   * no helper model gave an answer, which is not the same as "no".
   */
  async changesWords(turn: FileTurn, ref: FileRef, target: FileFormat): Promise<boolean | null> {
    const { ops } = turn.intent;
    const format = ref.format ?? target;
    const { request } = turn;
    const question = { request, format, target, others: ops, text: '', maxChars: 0 };
    const answer = await this.helper.ask(turn, {
      prompt: buildChangeQuestion(question),
      workflow: PAYG_WORKFLOW_OFFICE_EDIT_PLAN,
      part: `${ref.fileId ?? ref.handle}:words`,
      maxOutputTokens: readChatSetting(
        this.tunables,
        chatSettingsRegistry.settings.fileEditPlanMinOutputTokens,
      ),
      parse: parseChangeAnswer,
    });
    return answer === null ? null : answer.kind === 'REWRITE';
  }

  private async cells(
    userId: string,
    { fileId, text }: FileRef,
    format: FileFormat,
  ): Promise<WorkbookCells | null> {
    return format === FileFormat.XLSX && fileId !== undefined && text === undefined
      ? this.attachments.cells(fileId, userId)
      : null;
  }

  /** The text file-service read out of a stored file, whole. */
  async storedText(userId: string, ref: FileRef): Promise<string> {
    if (ref.fileId === undefined) {
      return '';
    }
    const [file] = await this.attachments.textOnly([ref.fileId], userId);
    return file?.extractedText ?? '';
  }
}
