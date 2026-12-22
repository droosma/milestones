import type { GameRoom } from './room.js';

declare global {
  // The bindings of wrangler.toml, also the type of `env` from `cloudflare:workers`.
  namespace Cloudflare {
    interface Env {
      GAME_ROOM: DurableObjectNamespace<GameRoom>;
      DB: D1Database;
    }
  }
}

export type Env = Cloudflare.Env;
