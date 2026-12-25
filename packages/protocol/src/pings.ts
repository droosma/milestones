/** The frame by which a client asks whether its socket still works. It is not
 *  JSON and no `ClientMessage`: a server answers it with `PONG` without
 *  reading it. A client sends it only to a server that says `pings`. */
export const PING = 'ping';
export const PONG = 'pong';
