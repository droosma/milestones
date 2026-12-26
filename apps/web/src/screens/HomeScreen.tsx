import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import { type BotLevel, maxPlayersOf, type ModeId } from '@milestones/engine';
import { type ListedFriend, type OpenGameItem, PACE_TEXT, type Pace } from '@milestones/protocol';

import { useAccount } from '../data/account';
import { NO_CONNECTION, isNoAnswer } from '../data/api';
import { formatRate, formatStreak } from '../data/format';
import {
  type CreateResult,
  TOO_MANY_GAMES,
  createGame,
  createGroup,
  type GroupResult,
  rememberBotLevel,
  savedBotLevel,
} from '../data/friendGame';
import { initials } from '../data/game';
import { gameName, turnText } from '../data/groupNames';
import { MAY_HAVE_MADE, guardedStart } from '../data/lostStart';
import { usePlayer } from '../data/player';
import { readyRematches } from '../data/rematch';
import { useKeptResigns } from '../data/keptResign';
import { RESIGNS_LATER } from '../data/offline';
import { raceSwitch } from '../data/race';
import { isAnytime, splitOpenGames } from '../data/relaxed';
import { useMyGames, useStats, useStatsClient } from '../data/stats';
import { previewsEnabled } from '../previews';
import { formatRoute, navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { BrandMark } from '../ui/BrandMark';
import { useSizes } from '../ui/useSizes';
import { FriendChoice } from './FriendChoice';
import { GameName } from './GameName';
import { LevelSheet } from './LevelSheet';
import { LEVELS, MODES, MODE_ORDER, modeName } from './modes';
import { PassOnSwitch } from './PassOnSwitch';
import { RaceSwitch } from './RaceSwitch';
import { RematchRequests } from './RematchRequests';
import { Searches, useFollowedSearches } from './Searches';
import { FindOpponent } from './FindOpponent';
import styles from './HomeScreen.module.css';

type BannerProps = {
  text: string;
  /** The Anytime game of the banner, which it names below the text. */
  game?: OpenGameItem | undefined;
  note?: string;
  onClick: () => void;
};

function Banner({ text, game, note, onClick }: BannerProps): JSX.Element {
  return (
    <button type="button" className={styles.banner} onClick={onClick}>
      <span className={styles.bannerText}>
        {text}
        {game !== undefined && (
          <span className={styles.bannerGame}>
            <GameName mode={game.mode} race={game.race} anytime />
          </span>
        )}
        {note !== undefined && <span className={styles.bannerGame}>{note}</span>}
      </span>
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--color-text-muted)"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M9 6 L15 12 L9 18" />
      </svg>
    </button>
  );
}

/** The home screen of docs/design/Home.dc.html: the signed-in player and their
 *  totals, the mode picker, the banners and the ways to start a game. A banner
 *  leads to each relaxed game that waits for you, and one back to the other
 *  open games. The ways to start are to find an opponent, to play a friend and
 *  to play the bot. */
export function HomeScreen(): JSX.Element {
  const previews = previewsEnabled();
  const account = useAccount();
  const { wide, compact } = useSizes();
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const name = state.status === 'signed-in' ? state.player.name : '';
  const stats = useStats();
  const totals = stats.status === 'ready' ? stats.data : null;
  // A new value loads the games again, after a search started or stopped.
  const [reload, setReload] = useState(0);
  const myGames = useMyGames(reload);
  const searches = useFollowedSearches(myGames);
  const loadAgain = (): void => {
    setReload((count) => count + 1);
  };
  const [finding, setFinding] = useState(false);
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  // A rematch that waits shows at the top, so the banner leaves it out.
  const ready =
    myGames.status === 'ready'
      ? readyRematches(playerId, myGames.data).map((game) => game.gameId)
      : [];
  // A found game has its own notice.
  const found = searches.found.map(({ game }) => game.gameId);
  // The relaxed games that wait for you have a banner each.
  const { yourTurn, waiting, other } = splitOpenGames(
    myGames.status === 'ready' ? myGames.data.open : [],
  );
  const openGames = [...other, ...waiting].filter(
    (game) => !ready.includes(game.gameId) && !found.includes(game.gameId),
  );
  const kept = useKeptResigns(playerId);
  const resigning =
    myGames.status === 'ready'
      ? myGames.data.open
          .filter((game) => kept.includes(game.gameId))
          .map((game) => ({
            gameId: game.gameId,
            text: `Back to your game with ${gameName(game) ?? 'Deleted player'}`,
          }))
      : kept.map((gameId) => ({ gameId, text: 'Back to your game' }));
  const unkept = <T extends OpenGameItem>(games: T[]): T[] =>
    games.filter((game) => !kept.includes(game.gameId));
  const others = unkept(openGames);
  const [openGame] = others;
  // The design mock of Home.dc.html opens with Express selected.
  const [selectedId, setSelectedId] = useState<ModeId>('express');
  const race = raceSwitch.use();
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [level, setLevel] = useState(savedBotLevel);
  const [botCount, setBotCount] = useState(1);
  // Another mode may take fewer.
  const maxBots = maxPlayersOf(selectedId) - 1;
  const bots = Math.min(botCount, maxBots);
  const [choosing, setChoosing] = useState<'play' | 'change' | null>(null);
  // A player who left Home while the game was created stays where they are.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The friends to choose from; `failed` when they did not load.
  const [choice, setChoice] = useState<ListedFriend[] | 'failed' | null>(null);
  const [choiceOffline, setChoiceOffline] = useState(false);

  /** Opens the choice behind Play with friends, also without any friends. */
  const playFriend = async (): Promise<void> => {
    setCreating(true);
    setFailure(null);
    setChoiceOffline(false);
    const loaded = await client.friends().catch((error: unknown) => {
      if (mounted.current) setChoiceOffline(isNoAnswer(error));
      return 'failed' as const;
    });
    if (!mounted.current) {
      return;
    }
    if (loaded === null) {
      expire();
    } else {
      setCreating(false);
      setChoice(loaded === 'failed' ? loaded : loaded.friends);
    }
  };

  /** Creates a game for friends with the link, at `pace` and for `players`, or
   *  with a `botLevel` one against the chosen number of bots. A game of two is
   *  made as ever, one of more is a group. */
  const play = async (botLevel?: BotLevel, pace?: Pace, players = 2): Promise<void> => {
    setCreating(true);
    setFailure(null);
    const seats = botLevel ? bots + 1 : players;
    const created = await guardedStart(client, (): Promise<CreateResult | GroupResult> =>
      seats === 2
        ? createGame(selectedId, botLevel, pace, race)
        : createGroup({
            mode: selectedId,
            seats,
            ...(botLevel && { bots: Array.from({ length: bots }, () => botLevel) }),
            pace,
            race,
          }),
    );
    if (!mounted.current) {
      return;
    }
    if (!created.ok) {
      if (created.reason === 'signed-out') {
        expire();
        return;
      }
      setCreating(false);
      setFailure(
        created.reason === 'too-many-games'
          ? TOO_MANY_GAMES
          : created.reason === 'may-have-made'
            ? MAY_HAVE_MADE
            : created.reason === 'no-answer'
              ? `${NO_CONNECTION}. Could not create the game. Try again.`
              : 'Could not create the game. Try again.',
      );
      return;
    }
    navigate({ screen: 'game', gameId: created.gameId });
  };

  const pickLevel = (picked: BotLevel): void => {
    rememberBotLevel(picked);
    setLevel(picked);
    setChoosing(null);
    if (choosing === 'play') {
      void play(picked);
    }
  };

  const modes = (
    <section className={styles.modes} aria-label="Choose a mode">
      <div className={styles.modesHead}>
        <h2 className={styles.modesTitle}>Choose a mode</h2>
        {selectedId === 'pileup' && (
          <a className={styles.rulesLink} href={formatRoute({ screen: 'cards', mode: 'pileup' })}>
            How to play Pile-up
          </a>
        )}
      </div>
      <div className={styles.modeList}>
        {MODE_ORDER.map((id) => {
          const mode = MODES[id];
          const isSelected = id === selectedId;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isSelected}
              className={isSelected ? styles.modeSelected : styles.mode}
              onClick={() => {
                setSelectedId(id);
              }}
            >
              <span className={isSelected ? styles.modeIconActive : styles.modeIcon}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={mode.icon} />
                </svg>
              </span>
              <span className={styles.modeName}>{modeName(id, race)}</span>
              <span className={styles.modeDescription}>{mode.description}</span>
              <span className={styles.modeLength}>{mode.typicalLength}</span>
            </button>
          );
        })}
      </div>
      <RaceSwitch mode={selectedId} />
      {selectedId === 'pileup' && <PassOnSwitch mode="pileup" />}
    </section>
  );

  // A wide window has the modes in a column of their own, after the column with
  // the buttons. The order in the page, and so of the keyboard focus, follows
  // the eye.
  return (
    <div
      className={styles.screen}
      data-short={compact > 0 || undefined}
      data-searching={searches.kept.length > 0 || undefined}
    >
      <RematchRequests games={myGames} />

      <header className={styles.header}>
        <div className={styles.brand}>
          <BrandMark size={26} />
          <h1 className={styles.brandName}>Milestones</h1>
        </div>
        <Avatar initials={initials(name)} color={account.me().avatarColor} size={44} />
      </header>

      <div className={styles.column}>
        <section className={styles.playerCard}>
          <div>
            <div className={styles.welcome}>Welcome back</div>
            <div className={styles.playerName}>{name}</div>
          </div>
          <dl className={styles.stats}>
            <div className={styles.stat}>
              <dt className={styles.statLabel}>Games</dt>
              <dd className={styles.statValue}>{totals?.total.games ?? '–'}</dd>
            </div>
            <div className={styles.stat}>
              <dt className={styles.statLabel}>Win rate</dt>
              <dd className={styles.statValue}>{formatRate(totals?.winRate ?? null)}</dd>
            </div>
            <div className={styles.stat}>
              <dt className={styles.statLabel}>Streak</dt>
              <dd className={styles.statValue}>{formatStreak(totals?.streak ?? null)}</dd>
            </div>
          </dl>
        </section>

        {myGames.status !== 'loading' && myGames.noConnection && (
          <p className={styles.offline} role="status">
            {NO_CONNECTION}
          </p>
        )}

        {!wide && modes}

        <Searches followed={searches} onChanged={loadAgain} />

        {resigning.map((game) => (
          <Banner
            key={game.gameId}
            text={game.text}
            note={RESIGNS_LATER}
            onClick={() => {
              navigate({ screen: 'game', gameId: game.gameId });
            }}
          />
        ))}

        {unkept(yourTurn)
          .filter((game) => !found.includes(game.gameId))
          .map((game) => (
            <Banner
              key={game.gameId}
              text={`Your turn against ${gameName(game) ?? 'Deleted player'}`}
              game={game}
              onClick={() => {
                navigate({ screen: 'game', gameId: game.gameId });
              }}
            />
          ))}

        {openGame === undefined ? null : others.length === 1 ? (
          <Banner
            // No name while the friend has not joined, or their account is gone.
            text={
              openGame.opponent === null
                ? 'Back to your game'
                : [`Back to your game with ${gameName(openGame)}`, turnText(openGame)]
                    .filter(Boolean)
                    .join(' · ')
            }
            game={isAnytime(openGame) ? openGame : undefined}
            onClick={() => {
              navigate({ screen: 'game', gameId: openGame.gameId });
            }}
          />
        ) : (
          <Banner
            text={`You have ${others.length} open games`}
            onClick={() => {
              navigate({ screen: 'games' });
            }}
          />
        )}

        <div className={styles.actions}>
          <div className={styles.startRow}>
            <button
              type="button"
              className={styles.findButton}
              disabled={creating}
              onClick={() => {
                setFinding(true);
              }}
            >
              Find an opponent
            </button>
          </div>
          <div className={styles.startRow}>
            <button
              type="button"
              className={styles.halfButton}
              disabled={creating}
              onClick={() => {
                void playFriend();
              }}
            >
              Play with friends
            </button>
            <button
              type="button"
              className={styles.halfButton}
              disabled={creating}
              onClick={() => {
                if (level === null) {
                  setChoosing('play');
                } else {
                  void play(level);
                }
              }}
            >
              Play the bot
            </button>
          </div>
          <div className={styles.botRow}>
            <label className={styles.levelButton}>
              Bots:{' '}
              <select
                className={styles.botSelect}
                value={bots}
                disabled={creating}
                onChange={(event) => {
                  setBotCount(Number(event.target.value));
                }}
              >
                {Array.from({ length: maxBots }, (_, index) => index + 1).map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            {level !== null && (
              <button
                type="button"
                className={styles.levelButton}
                onClick={() => {
                  setChoosing('change');
                }}
              >
                Bot level: {LEVELS[level].name} · Change
              </button>
            )}
          </div>
          {choice === null && failure !== null && (
            <p className={styles.error} role="alert">
              {failure}
            </p>
          )}
          {yourTurn.length > 0 && (
            <Banner
              text={`${PACE_TEXT.relaxed} games: ${yourTurn.length} ${yourTurn.length === 1 ? 'waits' : 'wait'} for you`}
              onClick={() => {
                navigate({ screen: 'games' });
              }}
            />
          )}
          {previews && (
            <button
              type="button"
              className={styles.challengeButton}
              onClick={() => {
                navigate({ screen: 'buddies', challenge: null });
              }}
            >
              Challenge a buddy
            </button>
          )}
        </div>
      </div>

      {wide && modes}

      {choice !== null && (
        <FriendChoice
          mode={selectedId}
          race={race}
          friends={choice}
          offline={choiceOffline}
          busy={creating}
          error={failure}
          onShareLink={(pace, players) => {
            void play(undefined, pace, players);
          }}
          onClose={() => {
            setChoice(null);
            setFailure(null);
          }}
        />
      )}

      {finding && (
        <FindOpponent
          mode={selectedId}
          race={race}
          onWaiting={() => {
            setFinding(false);
            loadAgain();
          }}
          onClose={() => {
            setFinding(false);
          }}
        />
      )}

      {choosing !== null && (
        <LevelSheet
          selected={level}
          onPick={pickLevel}
          onClose={() => {
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}
