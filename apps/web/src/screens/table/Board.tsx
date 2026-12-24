import { type CSSProperties, type JSX, type ReactNode, useContext } from 'react';

import { type Side, faceOf, getProfile } from '@milestones/engine';

import { Card, cardLabel } from '../../cards/Card';
import { GameContext, initials, useGameView, firstName } from '../../data/game';
import { ReactionContext } from '../../data/reactions';
import { YOUR_COLOR } from '../../data/serverGame';
import { Avatar } from '../../ui/Avatar';
import { BotAvatar } from '../../ui/BotAvatar';
import { isCompactTable, useSizes } from '../../ui/useSizes';
import { LEVELS } from '../modes';
import { GameName } from '../GameName';
import { ConnectionBanner } from './ConnectionBanner';
import { FlipStatus } from './FlipStatus';
import { type Hitting, LaidCards } from './LaidCards';
import { MilestoneTrail } from './MilestoneTrail';
import { ReactionButton } from './ReactionButton';
import { discardTakable } from './StepLine';
import styles from './Table.module.css';
import { TableMenu } from './TableMenu';
import { TurnTimer } from './TurnTimer';

/** The side that is not in play: in Flip each player sees the other side of
 *  the opponent's hand, and that other side lies on the side not in play
 *  (DESIGN.md 5). */
function flippedSide(side: Side): Side {
  return side === 'color' ? 'wild' : 'color';
}

/** The middle of the table of docs/design/Main.dc.html: the opponent strip,
 *  both piles around the turn timer and the milestone trail. Reads the view
 *  from the game client and draws the piles as buttons, enabled only in the
 *  draw step. `hitting` makes the opponent's melds targets of a hit. On a wide
 *  window `left` and `right` stand beside the piles; on a phone `below` follows
 *  them. */
export function Board(props: {
  hitting?: Hitting;
  below?: ReactNode;
  left?: ReactNode;
  /** Discards the selected card; set only when that is allowed. The discard
   *  pile then takes a tap or a dropped card. */
  onDiscard?: () => void;
  right?: ReactNode;
}): JSX.Element {
  const view = useGameView();
  const client = useContext(GameContext);
  const reactions = useContext(ReactionContext) !== null;
  const sizes = useSizes();
  const canDraw = view.step === 'draw';
  const milestones = getProfile(view.mode).milestones;
  const opponentMilestone = milestones[view.opponent.milestone - 1];
  const discardFace = view.discardTop === null ? null : faceOf(view.discardTop, view.side);
  const flip = getProfile(view.mode).deck === 'flip';
  const opponentOtherSide = view.opponent.otherSide;
  const otherFaces = opponentOtherSide.map((card) => faceOf(card, flippedSide(view.side)));
  // The ids of this row only count places, so motion follows a card by its face.
  const otherKeys = otherFaces.map((face) => JSON.stringify(face));

  return (
    <div className={styles.board}>
      <header className={styles.header}>
        {/* The room left of the titles balances the menu button, so they stay
            centred; with reactions their button takes it. */}
        {reactions ? (
          <ReactionButton you={{ initials: initials(view.you.name), color: YOUR_COLOR }} />
        ) : (
          <div className={styles.headerSpacer} />
        )}
        <div className={styles.headerTitles}>
          <h1 className={styles.headerTitle}>
            <GameName mode={view.mode} race={view.race} anytime={view.relaxed === true} /> · Hand{' '}
            {view.handNumber}
          </h1>
          <p className={styles.headerPoints}>
            {view.race
              ? `You ${view.you.milestone - 1} · ${firstName(view.opponent.name)} ${view.opponent.milestone - 1}`
              : `You ${view.you.points} pts · ${firstName(view.opponent.name)} ${view.opponent.points} pts`}
          </p>
        </div>
        <FlipStatus side={view.side} lastEvent={view.lastEvent} />
        <TableMenu leavable={view.opponent.bot || view.relaxed} severalDays={view.relaxed} />
      </header>

      <ConnectionBanner />

      {/* A soft gold edge while the opponent plays. */}
      <section
        className={styles.panel}
        aria-label={`Opponent ${view.opponent.name}`}
        data-anchor="opponent"
        data-active={view.step === 'done'}
      >
        <div className={styles.opponentTop}>
          {view.opponent.bot ? (
            <BotAvatar size={36} />
          ) : (
            <span className={styles.anchor} data-reaction-anchor="opponent">
              <Avatar
                initials={initials(view.opponent.name)}
                color={view.opponent.avatarColor}
                size={36}
                fontSize={14}
                ariaHidden
              />
            </span>
          )}
          <div className={styles.opponentInfo}>
            <div className={styles.opponentName}>
              {view.opponent.name}{' '}
              <span className={styles.opponentMeta}>
                {flip
                  ? `· ${view.opponent.handCount} ${view.opponent.handCount === 1 ? 'card' : 'cards'}`
                  : view.opponent.rating !== null && `· ${view.opponent.rating}`}
              </span>
            </div>
            {isCompactTable(sizes, flip) && !view.race && (
              <div className={styles.opponentPoints}>{view.opponent.points} pts</div>
            )}
            <div className={styles.opponentMilestone}>
              {view.opponent.level && `${LEVELS[view.opponent.level].name} · `}
              Milestone {view.opponent.milestone}
              {opponentMilestone === undefined ? '' : ` · ${opponentMilestone.label}`}
              {view.opponent.laidDown ? ' · laid down' : ''}
            </div>
          </div>
          {opponentOtherSide.length === 0 && (
            <div
              className={styles.backs}
              data-zone="theirs"
              role="img"
              aria-label={`${view.opponent.name} holds ${view.opponent.handCount} cards`}
            >
              {Array.from({ length: view.opponent.handCount }, (_, index) => (
                <span key={index} className={styles.backCard} aria-hidden="true">
                  <Card face={null} width={sizes.back} motion={`theirs-${index}`} />
                </span>
              ))}
            </div>
          )}
        </div>
        {/* Beside the opponent on a wide window; no box of its own on a phone. */}
        <div className={styles.opponentSide}>
          {opponentOtherSide.length > 0 && (
            <>
              <div className={styles.otherSideCaption}>
                You can see the other side of {firstName(view.opponent.name)}'s hand
              </div>
              <div
                className={styles.otherSideRow}
                data-zone="theirs"
                role="group"
                aria-label={`The other side of ${view.opponent.name}'s hand`}
                // The style sheet makes the overlap from the width and the count.
                style={
                  {
                    '--other-width': `${sizes.otherSide}px`,
                    '--other-count': opponentOtherSide.length,
                  } as CSSProperties
                }
              >
                {opponentOtherSide.map((card, index) => (
                  <Card
                    key={card.id}
                    face={otherFaces[index]!}
                    side={flippedSide(view.side)}
                    width={sizes.otherSide}
                    motion={`theirs-${otherKeys[index]}-${
                      otherKeys.slice(0, index).filter((key) => key === otherKeys[index]).length
                    }`}
                  />
                ))}
              </div>
            </>
          )}
          <LaidCards
            melds={view.opponent.melds}
            side={view.side}
            owner={`${view.opponent.name}'s`}
            hitting={props.hitting}
          />
        </div>
        <MilestoneTrail
          label={`${view.opponent.name}'s milestones: ${view.opponent.milestone - 1} of ${milestones.length} done`}
          current={view.opponent.milestone}
          total={milestones.length}
          laidDown={view.opponent.laidDown}
        />
      </section>

      <div className={styles.middle}>
        {props.left !== undefined && <div className={styles.beside}>{props.left}</div>}

        <section className={styles.piles} aria-label="Draw and discard piles">
          <div className={styles.pileColumn}>
            {/* Flip draws the other side of the top card face up under the
                pile (docs/design/Flip.dc.html, DESIGN.md 5); every other mode
                draws the card back. */}
            <button
              type="button"
              className={styles.pileButton}
              data-zone="draw"
              disabled={!canDraw}
              aria-label={`Draw pile, ${view.drawCount} cards left`}
              onClick={() => {
                client?.draw('pile');
              }}
            >
              <Card
                face={view.drawTopOtherSide}
                side={flippedSide(view.side)}
                width={sizes.pile}
                motion="draw"
              />
            </button>
            <span className={styles.pileLabel}>
              Draw · <span>{view.drawCount}</span>
            </span>
            {view.drawTopOtherSide !== null && (
              <span className={`${styles.pileLabel} ${styles.pileHint}`}>other side shown</span>
            )}
          </div>
          <TurnTimer />
          <div className={styles.pileColumn}>
            <button
              type="button"
              className={`${styles.pileButton} ${props.onDiscard === undefined ? '' : styles.pileDrop}`}
              data-zone="discard"
              data-drop={props.onDiscard === undefined ? undefined : true}
              disabled={props.onDiscard === undefined && (!canDraw || !discardTakable(view))}
              aria-label={`${
                discardFace === null
                  ? 'Discard pile, empty'
                  : `Discard pile, top card ${cardLabel(discardFace)}`
              }${props.onDiscard === undefined ? '' : ', discard the selected card here'}`}
              onClick={(event) => {
                if (props.onDiscard === undefined) {
                  client?.draw('discard');
                } else if (event.detail <= 1) {
                  // The second tap of a double tap that drew discards nothing.
                  props.onDiscard();
                }
              }}
            >
              <Card
                face={discardFace}
                side={view.side}
                width={sizes.pile}
                motion={view.discardTop === null ? undefined : `card-${view.discardTop.id}`}
              />
            </button>
            <span className={styles.pileLabel}>Discard</span>
            {view.lastEvent !== null && <span className={styles.pileLabel}>{view.lastEvent}</span>}
          </div>
        </section>

        {props.right !== undefined && <div className={styles.beside}>{props.right}</div>}
      </div>

      {view.recap !== undefined && <p className={styles.recap}>{view.recap}</p>}

      {props.below}
    </div>
  );
}
