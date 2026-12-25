import { useCallback, useEffect, useRef, useState } from 'react';

import type { FriendLinkItem } from '@milestones/protocol';

import { adoptSavedCode } from './friendLink';
import { usePlayer } from './player';
import { FRIENDS_REFRESH_MS, useStatsClient } from './stats';

/** The longest the time left of a link stays as it is on screen. */
const TICK_MS = 60_000;

/** The working friend links of the player, each with the time it has `left`.
 *  Loaded on mount, on `reload()` and, while the page is visible, every
 *  `FRIENDS_REFRESH_MS`. A link that ends goes away without a load. A failed
 *  load keeps what is shown. */
export function useFriendLinks(playerId: string): {
  links: (FriendLinkItem & { left: number })[];
  reload: () => void;
} {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [loaded, setLoaded] = useState<FriendLinkItem[]>([]);
  const [now, setNow] = useState(Date.now);
  // An older answer never replaces a newer one.
  const sent = useRef(0);
  const shown = useRef(0);

  const reload = useCallback(() => {
    const request = ++sent.current;
    void client.friendLinks().then(
      (data) => {
        if (request <= shown.current) return;
        shown.current = request;
        if (data === null) expire();
        else {
          setNow(Date.now());
          setLoaded(data.links);
        }
      },
      () => {},
    );
    // `expire` is new after each change of the player, which must not load again.
  }, [client]);

  useEffect(() => {
    // The list comes after the code of an earlier visit has its link again.
    void adoptSavedCode(playerId, (code) => client.ownFriendLinkId(code)).then(reload);
    const visible = () => {
      if (document.visibilityState !== 'hidden') reload();
    };
    const timer = setInterval(visible, FRIENDS_REFRESH_MS);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', reload);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', reload);
    };
  }, [client, playerId, reload]);

  const links = loaded
    .filter(({ endsAt }) => endsAt > now)
    .map((link) => ({ ...link, left: link.endsAt - now }));
  const next = links.length === 0 ? null : Math.min(TICK_MS, ...links.map(({ left }) => left));

  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => {
      setNow(Date.now());
    }, next);
    return () => {
      clearTimeout(timer);
    };
  }, [now, next]);

  return { links, reload };
}
