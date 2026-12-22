import { type JSX, useContext } from 'react';

import { type LaidMeld, type Side, faceOf, getProfile } from '@milestones/engine';

import { Card, cardLabel } from '../../cards/Card';
import { GameContext, initials, type TableView, useGameView } from '../../data/game';
import { Avatar } from '../../ui/Avatar';
import { MODES } from '../modes';
import { ConnectionBanner } from './ConnectionBanner';
import { FlipStatus } from './FlipStatus';
import { MilestoneTrail } from './MilestoneTrail';
import styles from './Table.module.css';
import { TableMenu } from './TableMenu';
import { TurnTimer } from './TurnTimer';

/** The first name of a player, for the points line of the header: the design
 *  shows "Mira 35 pts" for "Mira K.". */
function firstName(name: string): string {
  return name.split(' ')[0] ?? name;
}

/** The side that is not in play: in Flip each player sees the other side of
 *  the opponent's hand, and that other side lies on the side not in play
 *  (DESIGN.md 5). */
function flippedSide(side: Side): Side {
  return side === 'color' ? 'wild' : 'color';
}

/** The laid-down melds of one player as small cards: one card per card the
 *  melds hold, in display order. */
export function LaidCards(props: {
  melds: readonly LaidMeld[];
  side: TableView['side'];
  label?: string;
}): JSX.Element {
  return (
    <div className={styles.melds} role="group" aria-label={props.label ?? 'Laid-down melds'}>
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
  const flip = getProfile(view.mode).deck === 'flip';
  const opponentOtherSide = view.opponent.otherSide;

  return (
    <div className={styles.board}>
      <header className={styles.header}>
        {/* Balances the menu button, so the titles stay centred. */}
        <div className={styles.headerSpacer} />
        <div className={styles.headerTitles}>
          <h1 className={styles.headerTitle}>
            {MODES[view.mode].name} · Hand {view.handNumber}
          </h1>
          <p className={styles.headerPoints}>
            You {view.you.points} pts · {firstName(view.opponent.name)} {view.opponent.points} pts
          </p>
        </div>
        <FlipStatus side={view.side} lastEvent={view.lastEvent} />
        <TableMenu />
      </header>

      <ConnectionBanner />

      <section className={styles.panel} aria-label={`Opponent ${view.opponent.name}`}>
        <div className={styles.opponentTop}>
          <Avatar
            initials={initials(view.opponent.name)}
            color={view.opponent.avatarColor}
            size={36}
            fontSize={14}
            ariaHidden
          />
          <div className={styles.opponentInfo}>
            <div className={styles.opponentName}>
              {view.opponent.name}{' '}
              <span className={styles.opponentMeta}>
                {flip
                  ? `· ${view.opponent.handCount} ${view.opponent.handCount === 1 ? 'card' : 'cards'}`
                  : `· ${view.opponent.rating}`}
              </span>
            </div>
            <div className={styles.opponentMilestone}>
              Milestone {view.opponent.milestone}
              {opponentMilestone === undefined ? '' : ` · ${opponentMilestone.label}`}
              {view.opponent.laidDown ? ' · laid down' : ''}
            </div>
          </div>
          {opponentOtherSide.length === 0 && (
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
          )}
        </div>
        {opponentOtherSide.length > 0 && (
          <>
            <div className={styles.otherSideCaption}>
              You can see the other side of {firstName(view.opponent.name)}'s hand
            </div>
            <div
              className={styles.otherSideRow}
              role="group"
              aria-label={`The other side of ${view.opponent.name}'s hand`}
            >
              {opponentOtherSide.map((card) => (
                <Card
                  key={card.id}
                  face={faceOf(card, flippedSide(view.side))}
                  side={flippedSide(view.side)}
                  width={28}
                />
              ))}
            </div>
          </>
        )}
        <LaidCards melds={view.opponent.melds} side={view.side} />
        <MilestoneTrail
          label={`${view.opponent.name}'s milestones: ${view.opponent.milestone - 1} of ${milestones.length} done`}
          current={view.opponent.milestone}
          total={milestones.length}
        />
      </section>

      <section className={styles.piles} aria-label="Draw and discard piles">
        <div className={styles.pileColumn}>
          {/* Flip draws the other side of the top card face up under the
              pile (docs/design/Flip.dc.html, DESIGN.md 5); every other mode
              draws the card back. */}
          <button
            type="button"
            className={styles.pileButton}
            disabled={!canDraw}
            aria-label={`Draw pile, ${view.drawCount} cards left`}
            onClick={() => {
              client?.draw('pile');
            }}
          >
            <Card face={view.drawTopOtherSide} side={flippedSide(view.side)} width={64} />
          </button>
          <span className={styles.pileLabel}>
            Draw · <span>{view.drawCount}</span>
          </span>
          {view.drawTopOtherSide !== null && (
            <span className={styles.pileLabel}>other side shown</span>
          )}
        </div>
        <TurnTimer />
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
          {view.lastEvent !== null && <span className={styles.pileLabel}>{view.lastEvent}</span>}
        </div>
      </section>
    </div>
  );
}
