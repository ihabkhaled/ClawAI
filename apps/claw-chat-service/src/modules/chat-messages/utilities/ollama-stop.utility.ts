import { OLLAMA_CONNECTOR_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import { type StreamCancellationService } from '../services/stream-cancellation.service';
import type { FollowedStop, OllamaStop } from '../types/ollama-stop.types';
import { isUserStopSignal } from './user-stop.utility';

/** Local Ollama and Ollama Cloud: both answer in one buffered reply, so Stop has to abort the request itself. */
export function isOllamaTransport(provider: string): boolean {
  return provider === OLLAMA_PROVIDER || provider === OLLAMA_CONNECTOR_PROVIDER;
}

/** Follows a key another step holds: its user Stop ends this work, a replaced run does not. */
function followUserStop(source: AbortSignal): FollowedStop {
  const follower = new AbortController();
  const follow = (): void => {
    if (isUserStopSignal(source)) {
      follower.abort();
    }
  };
  follow();
  source.addEventListener('abort', follow, { once: true });
  return { signal: follower.signal, detach: () => source.removeEventListener('abort', follow) };
}

/**
 * Gives back a key this scope registered. A newer run that took the key keeps it: releasing by name alone would
 * remove that run's controller, and its Stop with it.
 */
function releaseOwned(
  cancellation: StreamCancellationService,
  key: string,
  controller: AbortController,
): void {
  const current = cancellation.getController(key);
  if (current === undefined || current === controller) {
    cancellation.release(key);
  }
}

function followedStop(held: AbortController): OllamaStop {
  const followed = followUserStop(held.signal);
  return {
    signal: followed.signal,
    stopped: () => followed.signal.aborted,
    owned: false,
    close: followed.detach,
  };
}

function ownedStop(cancellation: StreamCancellationService, key: string): OllamaStop {
  const controller = cancellation.register(key);
  return {
    signal: controller.signal,
    stopped: () => controller.signal.aborted,
    owned: true,
    close: () => releaseOwned(cancellation, key, controller),
  };
}

/** An owned key that only a user's Stop ends: a newer run taking the key over leaves this work running. */
function userOnlyOwnedStop(cancellation: StreamCancellationService, key: string): OllamaStop {
  const owned = ownedStop(cancellation, key);
  const followed = followUserStop(owned.signal);
  return {
    signal: followed.signal,
    stopped: () => followed.signal.aborted,
    owned: true,
    close: () => {
      followed.detach();
      owned.close();
    },
  };
}

/**
 * The Stop of one buffered call, or of one buffered answer with its rounds. Every provider that answers whole
 * (Ollama, and since 2026-11-30 any other buffered provider) has to have its request aborted by Stop.
 *
 * A step that already holds the thread's Stop key (a lab run, a Compare run, the media loop, a long reading, the
 * answer's own turn scope) keeps it and this one listens. Registering again would abort that step. With nobody
 * holding the key, it is registered for the length of this work. `turnSignal` remembers a Stop of the whole answer:
 * the registry forgets a key once it is stopped, so a later round would otherwise register it again and run.
 */
export function openCallStop(
  cancellation: StreamCancellationService,
  threadId: string,
  turnSignal: AbortSignal | undefined,
  userOnly = false,
): OllamaStop {
  if (turnSignal?.aborted === true) {
    return { signal: turnSignal, stopped: () => true, owned: false, close: () => {} };
  }
  const held = cancellation.getController(threadId);
  if (held !== undefined) {
    return followedStop(held);
  }
  return userOnly ? userOnlyOwnedStop(cancellation, threadId) : ownedStop(cancellation, threadId);
}

/**
 * The Stop of one streamed answer of any provider. It registers its own key (the lane, else the thread); a Compare
 * lane also listens to the run that holds the thread's key, which is the only key the web Stop can name.
 */
export function openStreamStop(
  cancellation: StreamCancellationService,
  key: string,
  threadId: string,
): OllamaStop {
  const own = ownedStop(cancellation, key);
  const run = key === threadId ? undefined : cancellation.getController(threadId);
  if (run === undefined) {
    return own;
  }
  const followed = followedStop(run);
  const signal = withCallerAbort(own.signal, followed.signal);
  return {
    signal,
    stopped: () => signal.aborted,
    owned: true,
    close: () => {
      followed.close();
      own.close();
    },
  };
}
