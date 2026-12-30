import { useEffect, useState } from 'react';
import type { JSX, ReactNode } from 'react';

import type { MyGames, SearchItem } from '@milestones/protocol';

import { rememberFound } from '../data/found';
import { usePlayer } from '../data/player';
import { type Followed, followSearches, forgetSearch, writeSearches } from '../data/search';
import { type Loaded, useStatsClient } from '../data/stats';
import { isModeId, navigate } from '../router';
import { GameName } from './GameName';
import { modeName } from './modes';
import styles from './Searches.module.css';
import { useSearch } from './useSearch';

/** What became of the searches of the player; nothing while the games load. */
export function useFollowedSearches(games: Loaded<MyGames>): Followed {
  const { state } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const data = games.status === 'ready' ? games.data : null;
  const followed =
    data === null
      ? { kept: [], found: [], missed: [] }
      : followSearches(playerId, data, Date.now());
  // Only a new answer of the server changes what to remember.
  useEffect(() => {
    if (data !== null) writeSearches(playerId, followSearches(playerId, data, Date.now()).kept);
  }, [playerId, data]);
  return followed;
}

const idOf = ({ mode, race, endsAt }: SearchItem): string => `${mode}:${race === true}:${endsAt}`;

function Row({ text, children }: { text: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className={styles.row}>
      <p className={styles.text}>{text}</p>
      <div className={styles.actions}>{children}</div>
    </div>
  );
}

/** The searches that wait, those that found a game and those that ran out, on
 *  Home and Games. `onChanged` loads the games again. The region stays in the
 *  page while empty, so that news is announced. */
export function Searches({
  followed,
  onChanged,
}: {
  followed: Followed;
  onChanged: () => void;
}): JSX.Element {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const { search, busy: searching, message } = useSearch();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Ended here, before the next load leaves it out.
  const [ended, setEnded] = useState<string[]>([]);

  const shown = (item: SearchItem): boolean => !ended.includes(idOf(item));
  const waiting = followed.kept.filter(
    (item) =>
      !followed.missed.includes(item) &&
      !followed.found.some((found) => found.search === item) &&
      shown(item),
  );

  function end(item: SearchItem): void {
    forgetSearch(playerId, item.mode, item.race);
    setEnded((ids) => [...ids, idOf(item)]);
  }

  async function stop(item: SearchItem): Promise<void> {
    setBusy(true);
    setFailed(false);
    const result = await client.stopSearch(item.mode, item.race);
    setBusy(false);
    if (result === 'signed-out') return expire();
    if (result === 'failed') return setFailed(true);
    // `gone`: it may have found a game, which the next load shows.
    if (result === 'stopped') end(item);
    onChanged();
  }

  return (
    <div className={styles.searches} role="status">
      {followed.found
        .filter(({ search: item }) => shown(item))
        .map(({ search: item, game }) => (
          <Row
            key={game.gameId}
            text={`Your game against ${game.opponent ?? 'Deleted player'} has started`}
          >
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                forgetSearch(playerId, item.mode, item.race);
                rememberFound(game.gameId, game.opponent ?? '');
                navigate({ screen: 'game', gameId: game.gameId });
              }}
            >
              Play
            </button>
          </Row>
        ))}
      {waiting.map((item) => (
        <Row
          key={idOf(item)}
          text={
            <>
              Looking for an opponent · <GameName mode={item.mode} race={item.race} anytime />
            </>
          }
        >
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={() => {
              void stop(item);
            }}
          >
            Stop
          </button>
        </Row>
      ))}
      {followed.missed.filter(shown).map((item) => {
        const { mode } = item;
        const known = isModeId(mode);
        return (
          <Row
            key={idOf(item)}
            text={`Nobody wanted to play ${modeName(mode, item.race)} this week.${known ? ' Search again?' : ''}`}
          >
            {known && (
              <button
                type="button"
                className={styles.primary}
                disabled={searching}
                onClick={() => {
                  void search(mode, item.race === true, onChanged);
                }}
              >
                Search again
              </button>
            )}
            <button
              type="button"
              className={styles.button}
              disabled={searching}
              onClick={() => {
                end(item);
                // Home lays itself out by the searches it remembers.
                onChanged();
              }}
            >
              No thanks
            </button>
          </Row>
        );
      })}
      {failed && <p className={styles.message}>Could not stop the search. Try again.</p>}
      {message !== null && <p className={styles.message}>{message}</p>}
    </div>
  );
}
