import { useState } from 'react';
import type { JSX, ReactNode } from 'react';

import { BOT_LEVELS, type BotLevel, turnSecondsOf } from '@milestones/engine';
import { PACE_TEXT, nextBotName } from '@milestones/protocol';

import { savedBotLevel } from '../data/friendGame';
import { shareLink } from '../data/friendLink';
import { initials } from '../data/game';
import { listNames } from '../data/groupNames';
import { useOffline } from '../data/offline';
import { OPPONENT_COLOR, type RoomIntent, type RoomMessage } from '../data/gameConnection';
import { formatRoute, navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../ui/BotAvatar';
import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import { EndGameButton } from './EndGameButton';
import { GameName } from './GameName';
import { LEVELS, NO_PASS_ON } from './modes';
import styles from './WaitingRoom.module.css';

const SHARED = {
  shared: 'Link shared.',
  copied: 'Link copied.',
  closed: 'The link was not shared.',
  failed: 'Could not copy. Select the link and copy it.',
};

/** The link to the game, which says who asks and who is asked already. */
function linkOf(room: RoomMessage): string {
  const names = room.seats.flatMap((seat, index) =>
    seat.bot || index === room.host || seat.name === null ? [] : [seat.name],
  );
  const from = room.host === null ? null : room.seats[room.host]!.name;
  return (
    location.origin +
    location.pathname +
    formatRoute({
      screen: 'game',
      gameId: room.gameId,
      words: {
        mode: room.mode,
        pace: room.pace,
        ...(room.race && { race: true as const }),
        ...(from !== null && { from }),
        ...(names.length > 0 && { with: names }),
      },
    })
  );
}

/** The question before a start that leaves invited players out. */
function StartSheet(props: { names: string[]; onStart: () => void; onWait: () => void }) {
  const { ref, onKeyDown } = useSheetFocus(props.onWait);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-sheet-title"
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
      >
        <h2 id="start-sheet-title" className={styles.question}>
          Start without waiting for {listNames(props.names)}?
        </h2>
        <div className={dialog.footer}>
          <button type="button" className={styles.primary} onClick={props.onStart}>
            Start
          </button>
          <button type="button" className={styles.secondary} onClick={props.onWait}>
            Wait
          </button>
        </div>
      </section>
    </div>
  );
}

/** The waiting room of a group, before the deal: the seats, and for the one who
 *  made it the ways to fill them and to start. */
export function WaitingRoom(props: {
  room: RoomMessage;
  /** Why the last change was refused, or that the connection is gone. */
  error: string | null;
  invites: ReactNode;
  onManage: (intent: RoomIntent) => void;
}): JSX.Element {
  const { room, onManage } = props;
  const [level, setLevel] = useState<BotLevel>(() => savedBotLevel() ?? 'normal');
  const [asking, setAsking] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const offline = useOffline();
  const host = room.host === room.you;
  const starting = room.startsAt !== null;
  const seated = room.seats.filter((seat) => seat.state !== 'invited').length;
  const invited = room.seats.flatMap((seat) =>
    seat.state === 'invited' && seat.name !== null ? [seat.name] : [],
  );
  const free = room.size - room.seats.length;
  const botName = nextBotName(room.seats.map((seat) => seat.name));
  const hostName = room.host === null ? null : room.seats[room.host]!.name;

  const share = async (): Promise<void> => {
    const url = linkOf(room);
    const outcome = await shareLink(url, 'Play Milestones with us');
    setShared(SHARED[outcome]);
    setLink(outcome === 'failed' ? url : null);
  };

  return (
    <div className={styles.screen}>
      {props.invites}
      <h1 className={styles.title}>Waiting room</h1>
      <p className={styles.hint}>
        <GameName mode={room.mode} race={room.race} anytime={room.pace === 'relaxed'} />
        {room.pace === 'live' &&
          ` · ${PACE_TEXT.live} · ${turnSecondsOf(room.mode)} seconds per turn`}
      </p>
      {room.passOn === false && <p className={styles.hint}>{NO_PASS_ON}</p>}
      <ul className={styles.seats} aria-label="Seats">
        {room.seats.map((seat, index) => {
          const name = seat.name ?? 'Player';
          const away = room.pace === 'live' && seat.state === 'joined' && !seat.connected;
          return (
            // The seats have no id of their own.
            <li className={styles.seat} key={index}>
              {seat.bot ? (
                <BotAvatar size={36} initial={name.charAt(0)} />
              ) : (
                <Avatar initials={initials(name)} color={OPPONENT_COLOR} size={36} ariaHidden />
              )}
              <span className={styles.who}>
                <span className={styles.name}>
                  {name}
                  {index === room.you && ' (you)'}
                </span>
                <span className={styles.state}>
                  {seat.state === 'invited'
                    ? 'Invited'
                    : seat.bot
                      ? `Bot · ${LEVELS[seat.level ?? 'normal'].name}`
                      : away
                        ? 'Away'
                        : 'In'}
                </span>
              </span>
              {host && index !== room.you && (
                <button
                  type="button"
                  className={styles.small}
                  disabled={starting || offline}
                  aria-label={`${seat.state === 'invited' ? 'Take back' : 'Remove'} ${name}`}
                  onClick={() => {
                    onManage({ type: 'removeSeat', seat: index as 0, revision: room.revision });
                  }}
                >
                  {seat.state === 'invited' ? 'Take back' : 'Remove'}
                </button>
              )}
            </li>
          );
        })}
        {Array.from({ length: free }, (_, index) => (
          <li className={styles.free} key={`free-${index}`}>
            Free seat
          </li>
        ))}
      </ul>

      {host && free > 0 && (
        <div className={styles.row}>
          <button
            type="button"
            className={styles.secondary}
            disabled={starting || offline}
            onClick={() => {
              onManage({ type: 'addBot', level });
            }}
          >
            Add {botName}
          </button>
          <select
            className={styles.select}
            aria-label="Level of the bot"
            value={level}
            onChange={(event) => {
              setLevel(event.target.value as BotLevel);
            }}
          >
            {BOT_LEVELS.map((each) => (
              <option key={each} value={each}>
                {LEVELS[each].name}
              </option>
            ))}
          </select>
        </div>
      )}

      {host && (
        <>
          <button type="button" className={styles.secondary} onClick={() => void share()}>
            Share the link
          </button>
          <p className={styles.hint} role="status">
            {shared}
          </p>
          {link !== null && <p className={styles.link}>{link}</p>}
        </>
      )}

      {props.error !== null && (
        <p className={styles.error} role="alert">
          {props.error}
        </p>
      )}
      <p className={styles.hint} role="status">
        {starting
          ? 'Starting when everybody is here…'
          : host
            ? seated < 2
              ? 'You can start with 2 players.'
              : null
            : `${hostName ?? 'The host'} starts the game`}
      </p>

      {host && (
        <button
          type="button"
          className={styles.primary}
          disabled={starting || seated < 2 || offline}
          onClick={() => {
            if (invited.length > 0) setAsking(true);
            else onManage({ type: 'start' });
          }}
        >
          Start
        </button>
      )}
      <EndGameButton
        gameId={room.gameId}
        label={host ? 'Cancel' : 'Leave'}
        failedText={host ? 'Could not cancel. Try again.' : 'Could not leave. Try again.'}
        className={styles.secondary!}
        confirm={host}
        onEnded={() => {
          navigate({ screen: 'home' });
        }}
      />
      <button
        type="button"
        className={styles.secondary}
        onClick={() => {
          navigate({ screen: 'home' });
        }}
      >
        Home
      </button>
      {asking && !starting && !offline && invited.length > 0 && (
        <StartSheet
          names={invited}
          onStart={() => {
            setAsking(false);
            onManage({ type: 'start' });
          }}
          onWait={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}
