# ADR-326: A restart finishes or hands back the answers being written

- Status: Accepted
- Date: 2026-12-24

## Context

Every release replaces the four chat-service replicas. On 2026-12-23 two chats that were being answered at that moment
got no reply in time. Two causes were found:

- The release script removed a replica with `docker rm -f`, a SIGKILL. No shutdown code ran, and the message was answered
  or reported only when the dead run's 20-second lease ended. The next replica could be one about to be killed as well.
- On an ordinary stop signal nothing waited for a running answer. The connections closed under it, the error was swallowed
  and the message was acknowledged, so no replica ever saw it again: silence.

## Decision

On SIGTERM chat-service stops taking messages, gives running answers 10 seconds to finish, then frees their leases and
leaves their messages unacknowledged, before the database, Redis and the broker close. Another replica takes each one. A text answer is
written there from the start. A picture, sound, video or file whose generation had already started is not started again:
the turn gets the interrupted notice (ADR-286). The user is still charged once. The release script now stops a replica (20-second limit) before it removes it.

## Options not taken

- **Waiting until every answer is finished.** A long answer takes minutes, and four replicas are replaced one by one.
- **Starting a cut picture, video or file again.** The media service bills every start (ADR-286).
- **A longer lease only.** It makes the wait after a kill longer and does nothing for the swallowed error.

## Consequences

- A replica that is writing an answer can take 10 seconds longer to stop. An idle one stops as before.
- The first release that carries this still stops the old replicas without the grace time.
- A hard kill (out of memory) still depends on the lease.
- `@claw/shared-rabbitmq` leaves a message unacknowledged when its handler fails during a shutdown, in every service.
  Before, it was acknowledged and republished from a timer that never ran.
