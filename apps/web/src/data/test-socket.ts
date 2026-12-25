// A stand-in for the `WebSocket` of a game, for the tests of its connection.

import type { LiveSearchMessage, ServerMessage } from '@milestones/protocol';

export class FakeSocket extends EventTarget {
  readyState = 0;
  sent: unknown[] = [];
  constructor(readonly url: string) {
    super();
  }
  send(data: string): void {
    // A ping is no JSON.
    this.sent.push(data === 'ping' ? data : JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  receive(message: ServerMessage | LiveSearchMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
  drop(code = 1006): void {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent('close', { code }));
  }
}
