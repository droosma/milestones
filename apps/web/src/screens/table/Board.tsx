import { type JSX, useContext } from 'react';

import { type LaidMeld, faceOf, getProfile } from '@milestones/engine';

import { Card, cardLabel } from '../../cards/Card';
import { GameContext, type TableView, useGameView } from '../../data/game';
import { MODES } from '../modes';
import { TimerRing } from './TimerRing';
import styles from './Table.module.css';

/** The initials of a player name, as the avatar of the opponent strip shows
 *  them: the first letter of the first two words, in upper case. */
function initials(name: string): string {
  return name
    .split(' ')
    .filter((word) => word !== '')
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

/** The first name of a player, for the points line of the header: the design
 *  shows "Mira 35 pts" for "Mira K.". */
function firstName(name: string): string {
  return name.split(' ')[0] ?? name;
}

/** One segment per milestone of the profile. The segments before the current
 *  milestone are gold, the current one lighter, the rest dark, as the trails
 *  of docs/design/Main.dc.html draw them. */
function MilestoneTrail(props: { label: string; current: number; total: number }): JSX.Element {
  const done = Math.max(0, props.current - 1);
  return (
    <div className={styles.trail} role="img" aria-label={props.label}>
      {Array.from({ length: props.total }, (_, index) => (
        <div
          key={index}
          className={
            index < done
              ? styles.trailDone
              : index === done
                ? styles.trailCurrent
                : styles.trailTodo
          }
        />
      ))}
    </div>
  );
}

/** The laid-down melds of one player as small cards: one card per card the
 *  melds hold, in display order. */
function LaidCards(props: { melds: readonly LaidMeld[]; side: TableView['side'] }): JSX.Element {
  return (
    <div className={styles.melds} role="group" aria-label="Laid-down melds">
      {props.melds.flatMap((meld) =>
        meld.cards.map((card) => (
          <Card key={card.id} face={faceOf(card, props.side)} side={props.side} width={30} />
        )),
      )}
    </div>
  );
}

/** The middle of the table of docs/design/Main.dc.html: the opponent strip,
 *  both piles around the turn timer and the milestone trail. Reads the view
 *  from the game client and draws the piles as buttons, enabled only in the
 *  draw step. */
export function Board(): JSX.Element {
  const view = useGameView();
  const client = useContext(GameContext);
  const canDraw = view.step === 'draw';
  const milestones = getProfile(view.mode).milestones;
  const opponentMilestone = milestones[view.opponent.milestone - 1];
  const discardFace = view.discardTop === null ? null : faceOf(view.discardTop, view.side);

  return (
    <div className={styles.board}>
      <header className={styles.header}>
        <h1 className={styles.headerTitle}>
          {MODES[view.mode].name} · Hand {view.handNumber}
        </h1>
        <p className={styles.headerPoints}>
          You {view.you.points} pts · {firstName(view.opponent.name)} {view.opponent.points} pts
        </p>
      </header>

      <section className={styles.panel} aria-label={`Opponent ${view.opponent.name}`}>
        <div className={styles.opponentTop}>
          <div className={styles.avatar} aria-hidden="true">
            {initials(view.opponent.name)}
          </div>
          <div className={styles.opponentInfo}>
            <div className={styles.opponentName}>
              {view.opponent.name}{' '}
              <span className={styles.opponentRating}>· {view.opponent.rating}</span>
            </div>
            <div className={styles.opponentMilestone}>
              Milestone {view.opponent.milestone}
              {opponentMilestone === undefined ? '' : ` · ${opponentMilestone.label}`}
              {view.opponent.laidDown ? ' · laid down' : ''}
            </div>
          </div>
          <div
            className={styles.backs}
            role="img"
            aria-label={`${view.opponent.name} holds ${view.opponent.handCount} cards`}
          >
            {Array.from({ length: view.opponent.handCount }, (_, index) => (
              <span key={index} className={styles.backCard} aria-hidden="true">
                <Card face={null} width={18} />
              </span>
            ))}
          </div>
        </div>
        <LaidCards melds={view.opponent.melds} side={view.side} />
        <MilestoneTrail
          label={`${view.opponent.name}'s milestones: ${view.opponent.milestone - 1} of ${milestones.length} done`}
          current={view.opponent.milestone}
          total={milestones.length}
        />
      </section>

      <section className={styles.piles} aria-label="Draw and discard piles">
        <div className={styles.pileColumn}>
          <button
            type="button"
            className={styles.pileButton}
            disabled={!canDraw}
            aria-label={`Draw pile, ${view.drawCount} cards left`}
            onClick={() => {
              client?.draw('pile');
            }}
          >
            <Card face={null} width={64} />
          </button>
          <span className={styles.pileLabel}>
            Draw · <span>{view.drawCount}</span>
          </span>
        </div>
        <TimerRing
          secondsLeft={view.secondsLeft}
          turnSeconds={view.secondsTotal}
          label="Your turn"
        />
        <div className={styles.pileColumn}>
          <button
            type="button"
            className={styles.pileButton}
            disabled={!canDraw}
            aria-label={
              discardFace === null
                ? 'Discard pile, empty'
                : `Discard pile, top card ${cardLabel(discardFace)}`
            }
            onClick={() => {
              client?.draw('discard');
            }}
          >
            <Card face={discardFace} side={view.side} width={64} />
          </button>
          <span className={styles.pileLabel}>Discard</span>
        </div>
      </section>

      <section className={styles.panel} aria-label="Your milestone">
        <div className={styles.milestoneHead}>
          <span className={styles.milestoneCaption}>
            Your milestone {view.you.milestone} of {milestones.length}
          </span>
        </div>
        <MilestoneTrail
          label={`Your milestones: ${view.you.milestone - 1} of ${milestones.length} done`}
          current={view.you.milestone}
          total={milestones.length}
        />
      </section>
    </div>
  );
}
