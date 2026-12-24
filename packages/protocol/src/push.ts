// Web Push: what the app and the server say to each other about notifications.

import { z } from 'zod';

/** `GET /api/push`: the VAPID public key, or null when the server sends no
 *  notifications. */
export const PushConfig = z.object({ publicKey: z.string().nullable() });
export type PushConfig = z.infer<typeof PushConfig>;

const base64url = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);

/** The body of `PUT /api/me/push`: the subscription of this browser. */
export const PushSubscriptionBody = z.object({
  endpoint: z.string().max(2000),
  keys: z.object({
    /** The public key of the browser, an uncompressed P-256 point. */
    p256dh: base64url(100),
    /** The authentication secret of 16 bytes. */
    auth: base64url(30),
  }),
  /** Whether this device also gets "your turn"; true when absent. */
  turns: z.boolean().optional(),
});
export type PushSubscriptionBody = z.infer<typeof PushSubscriptionBody>;

/** The body of `DELETE /api/me/push`. */
export const PushUnsubscribeBody = PushSubscriptionBody.pick({ endpoint: true });

/** What a notification carries, encrypted, to the service worker. */
export const PushMessage = z.object({
  body: z.string(),
  /** `invite:<gameId>`, `rematch:<gameId>`, `match:<gameId>`,
   *  `friend:<friendshipId>`, `friends:<friendshipId>` or `turn:<gameId>`: the same request or game
   *  replaces its notification, and the app closes it once it is over. The
   *  news of a new friend (`friends:`) is never over. */
  tag: z.string(),
  /** When the request or the turn is over, in epoch milliseconds; absent for a
   *  friend request. */
  endsAt: z.number().optional(),
});
export type PushMessage = z.infer<typeof PushMessage>;
