import type { Matchmaker } from './matchmaker.js';
import type { GameRoom } from './room.js';

declare global {
  // The bindings of wrangler.toml, also the type of `env` from `cloudflare:workers`.
  namespace Cloudflare {
    interface Env {
      GAME_ROOM: DurableObjectNamespace<GameRoom>;
      MATCHMAKER: DurableObjectNamespace<Matchmaker>;
      DB: D1Database;
      CF_VERSION: WorkerVersionMetadata;
      /** The address of the app, when it is not the address of the API. */
      APP_ORIGIN?: string;
      /** `true` allows `?dev=<name>` on a local host. Only the `dev` script sets it. */
      DEV_SIGN_IN?: string;
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_CLIENT_SECRET?: string;
      /** The keys of Web Push. Without all three, there are no notifications. */
      VAPID_PUBLIC_KEY?: string;
      VAPID_PRIVATE_KEY?: string;
      /** A `mailto:` or `https:` address for the push services. */
      VAPID_CONTACT?: string;
    }
  }
}

export type Env = Cloudflare.Env;
