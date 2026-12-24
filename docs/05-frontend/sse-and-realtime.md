# SSE and Real-Time Patterns

> Server-Sent Events, polling patterns, TanStack Query refetchInterval, and real-time UI.

---

## 1. Real-Time Communication Overview

ClawAI uses two patterns for real-time data:

| Pattern                  | Use Case                                                                  | Mechanism                      |
| ------------------------ | ------------------------------------------------------------------------- | ------------------------------ |
| SSE (Server-Sent Events) | Streaming AI responses, fallback attempts, image/file generation progress | fetch() + ReadableStream       |
| Polling                  | Waiting for completed AI messages, general data freshness                 | TanStack Query refetchInterval |

---

## 2. SSE Utility

The SSE utility is at `src/utilities/sse.utility.ts`. It uses `fetch()` instead of the native `EventSource` API because EventSource cannot set custom headers (needed for JWT authentication).

### Implementation

```typescript
// src/utilities/sse.utility.ts
export function connectSse(url: string, callbacks: SseCallbacks): SseConnection {
  const controller = new AbortController();
  void readSseStream(url, controller.signal, callbacks);
  return { close: () => controller.abort() };
}

async function readSseStream(
  url: string,
  signal: AbortSignal,
  callbacks: SseCallbacks,
): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal,
  });

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data:')) {
        const data = trimmed.slice(5).trim();
        if (data.length > 0) {
          callbacks.onMessage(data);
        }
      }
    }
  }
}
```

### Key Design Decisions

1. **No EventSource API** -- cannot set Authorization headers
2. **No JWT in URL query params** -- tokens would leak in server logs and browser history
3. **AbortController** -- allows clean connection teardown on component unmount
4. **Buffer handling** -- SSE messages may arrive across chunk boundaries
5. **Automatic reconnection** -- not implemented; the polling fallback handles recovery

---

## 3. Chat Stream Hook

The `useChatStream` hook manages the SSE connection for a chat thread:

```typescript
// src/hooks/chat/use-chat-stream.ts
export function useChatStream(threadId: string, isActive: boolean) {
  const [fallbackAttempts, setFallbackAttempts] = useState<FallbackAttemptInfo[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  const connectionRef = useRef<SseConnection | null>(null);

  useEffect(() => {
    if (!isActive || !threadId) return;

    const url = `${API_BASE_URL}/chat-messages/stream/${threadId}`;
    const connection = connectSse(url, {
      onMessage: (data: string) => {
        const parsed = JSON.parse(data) as StreamEvent;
        if (parsed.type === StreamEventType.FALLBACK_ATTEMPT) {
          setFallbackAttempts((prev) => [...prev, attempt]);
        }
        if (parsed.type === StreamEventType.ERROR) {
          setStreamError(parsed.error ?? 'All providers failed');
        }
      },
      onError: () => {
        // Falls back to polling automatically
      },
    });

    connectionRef.current = connection;
    return () => connection.close();
  }, [threadId, isActive]);

  return { fallbackAttempts, streamError, resetStream };
}
```

### Stream Event Types

```typescript
enum StreamEventType {
  FALLBACK_ATTEMPT = 'fallback_attempt', // Provider failed, trying next
  ERROR = 'error', // All providers failed
  COMPLETION = 'completion', // Message completed
}
```

---

## 4. Image Generation Listener

The `useImageGenerationListener` hook connects to the image generation SSE endpoint:

```
SSE URL: ${API_BASE_URL}/images/${imageId}/progress
```

It receives progress events during image generation and updates the UI in real-time.

---

## 5. File Generation Listener

The `useFileGenerationListener` hook connects to the file generation SSE endpoint:

```
SSE URL: ${API_BASE_URL}/file-generations/${generationId}/progress
```

---

## 6. Polling Patterns

### TanStack Query Automatic Polling

The global query config polls every 10 seconds:

```typescript
defaultOptions: {
  queries: {
    refetchInterval: 10 * 1000,  // 10 second polling for all queries
  },
},
```

### Conditional Polling (Waiting for AI Response)

When waiting for an AI response, increase polling frequency:

```typescript
useQuery({
  queryKey: queryKeys.threads.messages(threadId),
  queryFn: () => chatRepository.listMessages(threadId),
  refetchInterval: isWaitingForResponse ? 1000 : 10000, // 1s when waiting, 10s otherwise
});
```

### Polling Safety Limits

Polling has a maximum duration to prevent infinite loops:

- **Max polls**: 90 iterations at 1-second interval (3 minutes total)
- **Condition check**: Polling stops when `lastMessage.role === ASSISTANT`
- **Error messages**: If all providers fail, an error ASSISTANT message is stored in the DB, which satisfies the polling stop condition

### Polling + SSE Dual Path

The frontend uses both SSE and polling simultaneously:

1. **SSE (fast path)**: Receives events in real-time (fallback attempts, errors, completion)
2. **Polling (reliable path)**: Checks for new messages every 1 second while waiting

This dual approach ensures:

- Users see fallback attempts in real-time (via SSE)
- Messages are never missed (polling always works even if SSE fails)
- The "AI is thinking..." indicator stops correctly

### Language of the stream

The stream request carries the app language in `Accept-Language` like every other API call, and the stage lines it
brings (`progressStages`, the orchestration timeline) are worded by the page from the stage id, not shown as the
server's English. See `i18n-implementation.md` > "The chat harness panel follows the app language".

---

## 7. ThinkingIndicator Component

Shown while waiting for an AI response:

```tsx
function ThinkingIndicator({
  fallbackAttempts,
  streamError,
}: ThinkingIndicatorProps): ReactElement {
  return (
    <div className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      {streamError ? (
        <span className="text-destructive">{streamError}</span>
      ) : fallbackAttempts.length > 0 ? (
        <FallbackAttemptDisplay attempts={fallbackAttempts} />
      ) : (
        <span>{t('chat.thinking')}</span>
      )}
    </div>
  );
}
```

### States

1. **Thinking** -- default animated spinner with `t('chat.aiThinking')`
2. **Fallback attempt** -- shows which provider failed and what is being tried next
3. **Error** -- shows error message when all providers failed

---

## 8. Routing Transparency

After a message is completed, routing decision details are available:

```tsx
function RoutingTransparency({ decision }: RoutingTransparencyProps): ReactElement {
  return (
    <Collapsible>
      <CollapsibleTrigger>
        <Badge>
          {decision.selectedProvider} / {decision.selectedModel}
        </Badge>
        <span>Confidence: {decision.confidence}%</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div>Privacy: {decision.privacyClass}</div>
        <div>Cost: {decision.costClass}</div>
        <div>Reasons: {decision.reasonTags.join(', ')}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
```

---

## 9. Nginx SSE Configuration

For SSE to work correctly through the reverse proxy, Nginx requires special configuration:

```nginx
location /api/v1/chat-messages/stream {
    proxy_http_version 1.1;     # Required for persistent connections
    proxy_set_header Connection "";  # Remove Connection: close
    proxy_read_timeout 86400;   # 24-hour timeout
    proxy_buffering off;        # Send events immediately
    proxy_cache off;            # No caching
}
```

The same configuration applies to image generation SSE (`/api/v1/images/`) and file generation SSE (`/api/v1/file-generations/`).

---

## 10. Critical Lessons Learned

1. **Never use EventSource API** -- it cannot set Authorization headers
2. **Never pass JWT in URL query params** -- leaks in logs, history, Referer headers
3. **Always store error messages as ASSISTANT records** -- without this, polling for completed messages runs forever
4. **Always handle both SSE error events AND polling** -- SSE may fail silently
5. **Polling must have a max limit** (3 minutes) -- never allow infinite polling
6. **Frontend handles dual paths**: SSE error (fast) + polling finding error message (fallback)
7. **SSE connections are not refreshable** -- if the token expires during an SSE connection, the connection must be closed and re-established after token refresh
8. **A run this page just started must NOT ask for replay** (2026-09-10). The
   server's replay buffer holds the _previous_ run's terminal `DONE` until the
   backend clears it, which happens when the new run is accepted — but the
   client opens the stream before the POST has left the browser. A replaying
   connection therefore receives the old `DONE`, concludes the run is finished,
   drops the waiting flag, and thereby aborts the connection it just opened;
   the recovery effect then re-arms and the cycle repeats. Every turn is one
   request that returns `200` and dies with `net::ERR_ABORTED`.

   `useChatStream(threadId, isActive, replayPastEvents)` — pass `false` for an
   explicit send (it has missed nothing) and `true` only when recovering a run
   that was already in flight when the page loaded. That is what replay is for.

9. **A clean close is not a completion** (2026-09-10). The legacy chat stream
   observable never completes on `DONE`; only the client closes it. So the
   things that close it cleanly _server-side_ are an ownership rejection and a
   service restart — and a restart is precisely when reconnecting matters.
   Treating any clean close as terminal meant one transient blip permanently
   downgraded the thread to REST polling for the life of the page, with no
   error and nothing user-visible.

   `connectSse` now asks the consumer via `shouldReconnectAfterClose`, because
   only the consumer knows whether it actually saw a terminal event. The
   default is to reconnect.

10. **The reported CORS errors on this route were not CORS** (2026-09-10). CORS
    is configured in exactly one place (`claw-chat-service/src/main.ts`), nginx
    adds no `Access-Control` header anywhere, and the standard deployment is
    same-origin so CORS does not apply. A "blocked by CORS policy" logged
    against a request DevTools also shows as `200` plus `net::ERR_ABORTED` is
    Chrome mislabelling a connection cut while its headers were being consumed.
    Fix the aborts, not the headers. There _is_ a real CORS trap, but only when
    browsing the dev frontend on plain-HTTP `localhost:3000`, an origin absent
    from `CORS_ORIGINS`.

11. **The orchestration labs show the work log too** (2026-11-29). Best of N, Consensus, Cost
    ensemble, Decompose, Escalation, Pipeline, Repair, Role pack and Verify subscribe to the same
    `/chat-messages/stream/:threadId` channel as chat, and chat-service writes the "Reading all N
    parts of x.txt" (`LONG_INPUT`) and "The answer is long - writing part N" (`LONG_OUTPUT`) lines to
    it through `NarrationService.append(threadId, ...)` for every surface. The labs' stage hooks
    (`useOrchestrationStages`, `useBestOfNStream`, `useRolePackStages`) used to drop
    `StreamEventType.NARRATION` frames. They now keep them with `appendNarrationEntry` (a replayed
    frame is not added twice; Pipeline already read them through `useChatStream` and only passes them
    on), Decompose reads them from a second subscription (its stage rows come from the poll), and
    `OrchestrationPageShell`
    draws the one `NarrationLog` chat uses: open while the run is pending, collapsed once the
    result arrives. A new lab must read `narration` from its hook and pass it to the shell
    (`lab-work-log-contract.test.ts` fails otherwise).

12. **Linked video and post lines** (ADR-271). `MEDIA_LINK_*` narration frames carry codes, never sentences:
    `describeNarrationEntry` translates them (`MEDIA_LINK_FAILURE_KEYS`, `MEDIA_WATCH_REFUSAL_KEYS`; an unknown code
    shows the general sentence). `DOWNLOADING` with `media: "image"` is the picture wording.
    `NO_TRANSCRIPT` is a whole sentence per reason (`MEDIA_TRANSCRIPT_REFUSAL_KEYS`).
    A public platform page (ADR-275) adds two optional params. `FAILED.blockedReason` replaces the code's sentence
    with why the page said no (`PLATFORM_BLOCKED_REASON_KEYS`: login wall, human check, rate limit, refused, needs a
    full browser, gone, unsupported, unavailable, failed the safety check). `READ.provenance` `archived` or `snippet`
    says the text is an archived copy or only a search preview (`PLATFORM_PROVENANCE_READ_KEYS`). A missing or
    unknown value reads as before. Every surface draws these through the one `NarrationLog` (live chat, the stored
    answer, Compare lanes, the labs). A new value in chat-service fails
    `narration-platform-link.utility.test.ts` until the web has its enum member and a sentence in 13 locales.

13. **A replay that lost frames says so** (2026-12-11, ADR-287). The replay buffer holds the last 100 frames
    of a thread. When a reconnect or a reload needs older ones, the stream starts with
    `{ type: "replay_truncated", sequence: N }`: everything up to `N` that you did not already receive is gone.
    Any new consumer of `/chat-messages/stream/:threadId` feeds every frame to `createReplayGapDetector()`
    (`utilities/replay-gap.utility.ts`); it answers `true` only for a real loss.

    | Consumer                                                          | On a gap                                                                 |
    | ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
    | `useChatStream` (chat, Pipeline)                                  | Clears live text, shows `ReplayGapNotice`, reloads messages              |
    | `useParallelStream` (Compare)                                     | Clears every lane's live text, shows the notice; the poll brings answers |
    | `useOrchestrationStages`, `useBestOfNStream`, `useRolePackStages` | Add one "missed" row to the timeline; results come from the poll         |

    Live text comes back on `REQUEST_ACCEPTED` or `SEARCH_CONTINUATION`, which start it from the first word.
    A reconnect resumes from `Last-Event-ID` even on a `?replay=false` connection. `connectSse` never takes a
    heartbeat's `id:` as the resume point (it is the server framework's own counter).

14. **Interim bubbles** (2026-12-11). What a model says before it calls a tool is its own bubble above the
    final answer ([ADR-289](../13-adr/adr-289-what-a-model-says-before-a-tool-call-is-its-own-bubble.md)). The
    web reads two things chat-service sends:

    | Where        | Shape                                                                       |
    | ------------ | --------------------------------------------------------------------------- |
    | Live frame   | `{ type: "assistant_segment", segment: { index, text } }`, never terminal   |
    | Stored reply | `metadata.answerSegments: string[]`, at most 10; `content` is the end reply |

    `useChatStream` keeps one bubble per `index` (a repeat replaces it) and empties the live text, so the same
    words are not shown twice. `REQUEST_ACCEPTED`, `FALLBACK_ATTEMPT`, `SEARCH_CONTINUATION`,
    `REPLAY_TRUNCATED` and a reset drop the live bubbles. One component, `AnswerSegments`, draws them in the
    live footer, the stored message and a Compare lane (stored only: Compare has no live bubbles). Copy,
    quote, read-aloud and export act on the final answer only. A message without the key renders as before.
