import { createHash, randomUUID } from 'node:crypto';

import { type ChatMessage, type ChatThread, RoutingMode } from '../../../generated/prisma';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { VIDEO_DIRECTOR_WORKFLOW } from '../constants/video-project-dispatch.constants';
import type { DirectorModelArgs, ToolDirectorModelArgs } from '../types/video-director-model.types';
import type { ThreadSettings } from '../types/execution.types';
import type { DirectorModelAsk, DirectorModelTarget } from '../types/video-project-dispatch.types';
import { noteDirectorRequest } from './director-charges.utility';
import { isGenerationProvider } from './generation-provider.utility';
import { readingContext } from './long-input.utility';
import { currentAnswerLane, currentTurnKey } from './turn-charge.utility';

/**
 * The chat model that answered this thread last: the one the user picked, or the one Auto chose for them. A
 * picture, video or file answer does not count, it is not a model that can write a storyboard.
 */
export function chatModelOf(messages: readonly ChatMessage[]): DirectorModelTarget | undefined {
  for (const message of [...messages].reverse()) {
    if (message.role !== 'ASSISTANT') continue;
    const { provider, model } = message;
    if (provider === null || model === null || isGenerationProvider(provider)) continue;
    return { provider, model };
  }
  return undefined;
}

/**
 * `{ pickedModel }` when the user picked a chat model for this thread, so it directs the video from the very first
 * message. Nothing in Auto (a stored old pick is not today's choice) or when the pick itself makes media.
 */
export function pickedModelPart(
  thread: Pick<ChatThread, 'routingMode' | 'preferredProvider' | 'preferredModel'>,
): Pick<ThreadSettings, 'pickedModel'> {
  const { routingMode, preferredProvider: provider, preferredModel: model } = thread;
  if (routingMode !== RoutingMode.MANUAL_MODEL || !provider || !model) return {};
  return isGenerationProvider(provider) ? {} : { pickedModel: { provider, model } };
}

/** One per routed turn and lane, short enough for auth; random where no turn is being charged. */
function directorRun(): string {
  const turn = currentTurnKey();
  return turn === undefined
    ? randomUUID()
    : createHash('sha256')
        .update(`${turn}:${currentAnswerLane() ?? ''}`)
        .digest('hex')
        .slice(0, 32);
}

/**
 * Lets the user's own chat model write the storyboard. It goes through the same chokepoint as a chat answer
 * (`callProvider`), so the user's token cost is held and settled once per call, under an id of this run: a
 * regenerate and each Compare lane have their own; a redelivery names the same hold, so a turn restarted after
 * paying can still give it back (it is not billed twice, by the turn's charge claims). Whatever the provider is
 * (Claude, GPT, Gemini, Ollama), the call is the same. No model, or no usable reply, is `null` and the admin
 * planner chain takes over. Nothing of the prompt or the reply is logged.
 */
export function buildDirectorModel(args: DirectorModelArgs): DirectorModelAsk | undefined {
  const { context, routingMode, callProvider } = args;
  const target = args.pickedModel ?? chatModelOf(context.threadMessages);
  const anchor = context.threadMessages.at(-1);
  if (target === undefined || anchor === undefined) return undefined;
  let calls = 0;
  const run = directorRun();
  return async (call) => {
    calls += 1;
    const requestId = `${VIDEO_DIRECTOR_WORKFLOW}:${run}:${String(calls)}`;
    await noteDirectorRequest(requestId);
    const turn: ChatMessage = {
      ...anchor,
      id: `${anchor.id}:director:${String(calls)}`,
      role: 'USER',
      content: `${call.system}\n\n${call.user}`,
      metadata: null,
    };
    try {
      const response = await callProvider(
        target.provider,
        target.model,
        readingContext(context, [turn]),
        Date.now(),
        false,
        { maxTokens: call.maxOutputTokens },
        routingMode,
        undefined,
        undefined,
        {
          requestId,
          threadId: anchor.threadId,
          workflow: VIDEO_DIRECTOR_WORKFLOW,
        },
      );
      return response.content.trim().length === 0 ? null : response.content;
    } catch {
      return null;
    }
  };
}

/**
 * The director of a video a chat model asked for with `generate_video`: that model, when the user picked it by hand
 * (manual mode, or their own Compare lane). Auto, and a substitute answering for a failed pick, leave the story to
 * the admin's planner models (undefined).
 */
export function toolDirectorModel(args: ToolDirectorModelArgs): DirectorModelAsk | undefined {
  const { context, provider, model, routingMode, usedFallback, callProvider } = args;
  const isLane = context.platformSurface === ChatSurface.COMPARE;
  if (usedFallback || (routingMode !== RoutingMode.MANUAL_MODEL && !isLane)) return undefined;
  if (isGenerationProvider(provider)) return undefined;
  return buildDirectorModel({
    context,
    routingMode,
    pickedModel: { provider, model },
    callProvider,
  });
}
