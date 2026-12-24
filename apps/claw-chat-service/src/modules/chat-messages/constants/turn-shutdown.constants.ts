// invariant(wire): the stop timeout of chat-service in every compose file (20 s) must stay above this plus closing the connections.
export const TURN_SHUTDOWN_GRACE_MS = 10_000;
