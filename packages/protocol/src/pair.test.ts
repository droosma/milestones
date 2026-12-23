import { describe, expect, it } from 'vitest';

import { ClientMessage } from './client.js';
import { ViewerEvent } from './server.js';

describe('a hit with a pair', () => {
  const message = { type: 'hit', cardId: 1, owner: 0, meldIndex: 0 };
  const event = { type: 'hit', player: 0, owner: 1, meldIndex: 0, cardId: 1 };

  it('keeps the second card in the message and the event', () => {
    expect(ClientMessage.parse({ ...message, secondCardId: 2 })).toMatchObject({ secondCardId: 2 });
    expect(ViewerEvent.parse({ ...event, secondCardId: 2 })).toMatchObject({ secondCardId: 2 });
  });

  it('still reads a message and an event without it', () => {
    expect(ClientMessage.parse(message)).toEqual(message);
    expect(ViewerEvent.parse(event)).toEqual(event);
  });
});
