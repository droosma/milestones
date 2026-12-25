import { PING, PONG } from '@milestones/protocol';

/** Lets the runtime answer each ping of a socket of the object, which does not
 *  wake a sleeping one and reaches no handler. */
export function answerPings(ctx: DurableObjectState): void {
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
}
