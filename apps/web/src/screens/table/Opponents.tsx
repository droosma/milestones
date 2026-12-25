// The other players of a group, in the order of play (DESIGN.md 4). One
// component in two sizes: small tiles above the piles on a phone, columns with
// each player's own groups on a wide window.

import type { JSX, ReactNode } from 'react';

import type { PlayerIndex } from '@milestones/engine';

import { type OpponentView, initials, nextToPlay, useGameView } from '../../data/game';
import { Avatar } from '../../ui/Avatar';
import { BotAvatar } from '../../ui/BotAvatar';
import { useSizes } from '../../ui/useSizes';
import { type Hitting, LaidCards } from './LaidCards';
import styles from './Opponents.module.css';

const cards = (count: number): string => `${count} ${count === 1 ? 'card' : 'cards'}`;

/** `shown`, in Flip: whose other side of the hand shows; a tap on a tile picks
 *  another one with `onShow`. */
export function Opponents(props: {
  hitting?: ((seat: PlayerIndex) => Hitting | undefined) | undefined;
  shown?: PlayerIndex | undefined;
  onShow?: ((seat: PlayerIndex) => void) | undefined;
  /** What a column of a wide window holds between the tile and the groups. */
  under?: ((seat: PlayerIndex) => ReactNode) | undefined;
}): JSX.Element {
  const view = useGameView();
  const { wide } = useSizes();
  const next = nextToPlay(view);

  return (
    <ul
      className={wide ? styles.wide : styles.tiles}
      aria-label="Opponents, in the order of play"
      style={{
        gridTemplateColumns: `repeat(${wide ? view.opponents.length : Math.min(view.opponents.length, 3)}, minmax(0, 1fr))`,
      }}
    >
      {view.opponents.map((opponent, index) => {
        const seat = (index + 1) as PlayerIndex;
        return (
          <li key={seat} className={styles.column}>
            <Tile
              opponent={opponent}
              seat={seat}
              playing={view.turn === seat && !opponent.out}
              next={next === seat}
              race={view.race === true}
              shown={props.shown === seat}
              onShow={opponent.out ? undefined : props.onShow}
            />
            {wide && props.under?.(seat)}
            {wide && opponent.melds.length > 0 && (
              <div className={styles.melds}>
                <LaidCards
                  seat={seat}
                  melds={opponent.melds}
                  side={view.side}
                  owner={`${opponent.name}'s`}
                  label={`${opponent.name}'s laid-down melds`}
                  hitting={props.hitting?.(seat)}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Tile(props: {
  opponent: OpponentView;
  seat: PlayerIndex;
  playing: boolean;
  next: boolean;
  race: boolean;
  shown: boolean;
  onShow: ((seat: PlayerIndex) => void) | undefined;
}): JSX.Element {
  const { opponent, seat, playing, next, race, shown, onShow } = props;
  const flags = [
    opponent.laidDown && 'laid down',
    opponent.blocked && 'blocked',
    opponent.out && 'out',
  ].filter((flag) => typeof flag === 'string');
  const label = [
    opponent.name,
    cards(opponent.handCount),
    `milestone ${opponent.milestone}`,
    !race && `${opponent.points} points`,
    ...flags,
    playing && 'playing now',
    next && 'plays next',
  ]
    .filter(Boolean)
    .join(', ');
  const content = (
    <>
      <span className={styles.head}>
        <span className={styles.anchor} data-reaction-anchor={seat} data-seat-place={seat}>
          {opponent.bot ? (
            <BotAvatar size={24} initial={opponent.name.charAt(0)} />
          ) : (
            <Avatar
              initials={initials(opponent.name)}
              color={opponent.avatarColor}
              size={24}
              ariaHidden
            />
          )}
        </span>
        <span className={styles.name}>{opponent.name}</span>
        {next && (
          <span className={styles.next} aria-hidden="true">
            ➜
          </span>
        )}
      </span>
      <span className={styles.numbers}>
        {cards(opponent.handCount)}
        {!race && ` · ${opponent.points} pts`}
      </span>
      <span className={`${styles.numbers} ${styles.status}`}>
        M{opponent.milestone}
        {/* 'blocked' and 'out' first: they matter most on a narrow tile. */}
        {flags.length > 0 && (
          <span className={styles.flags}> · {flags.toReversed().join(' · ')}</span>
        )}
      </span>
    </>
  );
  const shared = {
    className: styles.tile,
    'data-anchor': `seat-${seat}`,
    'data-active': playing,
    'data-out': opponent.out,
    'aria-label': label,
  };
  return onShow === undefined ? (
    <div {...shared} role="group">
      {content}
    </div>
  ) : (
    <button
      {...shared}
      type="button"
      aria-pressed={shown}
      onClick={() => {
        onShow(seat);
      }}
    >
      {content}
    </button>
  );
}
