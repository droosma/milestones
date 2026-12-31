import { type CSSProperties, type JSX, type ReactNode, useContext, useState } from 'react';

import { type PlayerIndex, type Side, faceOf, getProfile } from '@milestones/engine';

import { Card, cardLabel } from '../../cards/Card';
import {
  type LastDraw,
  type OpponentView,
  GameContext,
  firstName,
  initials,
  seatName,
  useGameView,
} from '../../data/game';
import { useOffline } from '../../data/offline';
import { ReactionContext } from '../../data/reactions';
import { YOUR_COLOR } from '../../data/gameConnection';
import { Avatar } from '../../ui/Avatar';
import { BotAvatar } from '../../ui/BotAvatar';
import { isCompactTable, useSizes } from '../../ui/useSizes';
import { LEVELS } from '../modes';
import { ConnectionNotice } from '../ConnectionNotice';
import { GameName } from '../GameName';
import { ConnectionBanner } from './ConnectionBanner';
import { FlipStatus } from './FlipStatus';
import { type Hitting, LaidCards } from './LaidCards';
import { MilestoneTrail } from './MilestoneTrail';
import { Opponents } from './Opponents';
import { PointsHelp } from './points';
import { ReactionButton } from './ReactionButton';
import { discardTakable } from './StepLine';
import styles from './Table.module.css';
import { MilestoneHelp } from '../rules/MilestoneRules';
import { TableMenu } from './TableMenu';
import menuStyles from './TableMenu.module.css';
import { TurnTimer } from './TurnTimer';

/** The side that is not in play: in Flip each player sees the other side of
 *  the opponent's hand, and that other side lies on the side not in play
 *  (DESIGN.md 5). */
function flippedSide(side: Side): Side {
  return side === 'color' ? 'wild' : 'color';
}

/** The strip of the only opponent of a game of two. */
function Duel(props: { hitting: Props['hitting'] }): JSX.Element {
  const view = useGameView();
  const opponent = view.opponents[0]!;
  const sizes = useSizes();
  const milestones = getProfile(view.mode).milestones;
  const opponentMilestone = milestones[opponent.milestone - 1];
  const flip = getProfile(view.mode).deck === 'flip';
  return (
    <>
      {/* A soft gold edge while the opponent plays. */}
      <section
        className={styles.panel}
        aria-label={`Opponent ${opponent.name}`}
        data-anchor="seat-1"
        data-active={view.step === 'done'}
      >
        <div className={styles.opponentTop}>
          {opponent.bot ? (
            <BotAvatar size={36} initial={opponent.name.charAt(0)} />
          ) : (
            <span className={styles.anchor} data-reaction-anchor={1}>
              <Avatar
                initials={initials(opponent.name)}
                color={opponent.avatarColor}
                size={36}
                fontSize={14}
                ariaHidden
              />
            </span>
          )}
          <div className={styles.opponentInfo}>
            <div className={styles.opponentName}>
              {opponent.name}{' '}
              <span className={styles.opponentMeta}>
                {flip
                  ? `· ${opponent.handCount} ${opponent.handCount === 1 ? 'card' : 'cards'}`
                  : opponent.rating !== null && `· ${opponent.rating}`}
              </span>
            </div>
            {isCompactTable(sizes, flip) && !view.race && (
              <div className={styles.opponentPoints}>{opponent.points} pts</div>
            )}
            <div className={styles.opponentMilestone}>
              {opponent.level && `${LEVELS[opponent.level].name} · `}
              Milestone {opponent.milestone}
              {opponentMilestone === undefined ? '' : ` · ${opponentMilestone.label}`}
              {opponent.laidDown ? ' · laid down' : ''}
            </div>
          </div>
          {opponent.otherSide.length === 0 && (
            <div
              className={styles.backs}
              data-zone="theirs"
              role="img"
              aria-label={`${opponent.name} holds ${opponent.handCount} cards`}
            >
              {Array.from({ length: opponent.handCount }, (_, index) => (
                <span key={index} className={styles.backCard} aria-hidden="true">
                  <Card face={null} width={sizes.back} motion={`theirs-${index}`} />
                </span>
              ))}
            </div>
          )}
        </div>
        {/* Beside the opponent on a wide window; no box of its own on a phone. */}
        <div className={styles.opponentSide}>
          <OtherSide opponent={opponent} />
          <LaidCards
            seat={1}
            melds={opponent.melds}
            side={view.side}
            owner={`${opponent.name}'s`}
            hitting={props.hitting?.(1)}
          />
        </div>
        <MilestoneTrail
          label={`${opponent.name}'s milestones: ${opponent.milestone - 1} of ${milestones.length} done`}
          current={opponent.milestone}
          total={milestones.length}
          laidDown={opponent.laidDown}
        />
      </section>
    </>
  );
}

/** Flip: the other side of one opponent's hand. */
function OtherSide({
  opponent,
  narrow,
}: {
  opponent: OpponentView;
  /** In a column of a group: one overlapping row without the caption. */
  narrow?: boolean;
}): JSX.Element | null {
  const view = useGameView();
  const sizes = useSizes();
  // In a column of a wide window it is as small as the groups below it.
  const width = narrow && sizes.wide ? sizes.groupMeld : sizes.otherSide;
  const otherFaces = opponent.otherSide.map((card) => faceOf(card, flippedSide(view.side)));
  // The ids of this row only count places, so motion follows a card by its face.
  const otherKeys = otherFaces.map((face) => JSON.stringify(face));
  if (opponent.otherSide.length === 0) return null;
  return (
    <>
      {!narrow && (
        <div className={styles.otherSideCaption}>
          You can see the other side of {firstName(opponent.name)}'s hand
        </div>
      )}
      <div
        className={
          narrow ? `${styles.otherSideRow} ${styles.otherSideNarrow}` : styles.otherSideRow
        }
        data-zone="theirs"
        role="group"
        aria-label={`The other side of ${opponent.name}'s hand`}
        // The style sheet makes the overlap from the width and the count.
        style={
          {
            '--other-width': `${width}px`,
            '--other-count': opponent.otherSide.length,
          } as CSSProperties
        }
      >
        {opponent.otherSide.map((card, index) => (
          <Card
            key={card.id}
            face={otherFaces[index]!}
            side={flippedSide(view.side)}
            width={width}
            motion={`theirs-${otherKeys[index]}-${
              otherKeys.slice(0, index).filter((key) => key === otherKeys[index]).length
            }`}
          />
        ))}
      </div>
    </>
  );
}

function DrawMark(props: { source: LastDraw['source'] }): JSX.Element {
  const view = useGameView();
  const drew = view.lastDraw?.source === props.source ? view.lastDraw : null;
  return (
    <span className={styles.drawMark} data-draw-mark={props.source}>
      {drew !== null && (
        <>
          <span className={styles.drawName}>{seatName(view, drew.seat)}</span>
          <span className={styles.drawVerb}> drew</span>
        </>
      )}
    </span>
  );
}

type Props = {
  /** The melds of an opponent, by seat, as targets of a hit. */
  hitting?: ((seat: PlayerIndex) => Hitting | undefined) | undefined;
  below?: ReactNode;
  left?: ReactNode;
  /** Discards the selected card; set only when that is allowed. The discard
   *  pile then takes a tap or a dropped card. */
  onDiscard?: (() => void) | undefined;
  right?: ReactNode;
};

/** The middle of the table of docs/design/Main.dc.html: the opponent strip,
 *  both piles around the turn timer and the milestone trail. Reads the view
 *  from the game client and draws the piles as buttons, enabled only in the
 *  draw step. `hitting` makes the opponent's melds targets of a hit. On a wide
 *  window `left` and `right` stand beside the piles; on a phone `below` follows
 *  them. */
export function Board(props: Props): JSX.Element {
  const view = useGameView();
  const opponent = view.opponents[0]!;
  const group = view.opponents.length > 1;
  const client = useContext(GameContext);
  const reactions = useContext(ReactionContext) !== null;
  const sizes = useSizes();
  const offline = useOffline();
  const canDraw = view.step === 'draw' && !offline;
  const discardFace = view.discardTop === null ? null : faceOf(view.discardTop, view.side);
  const flip = getProfile(view.mode).deck === 'flip';
  // Flip, a group: whose other side shows, the next player's at first.
  const [picked, setPicked] = useState<PlayerIndex | null>(null);
  const active = view.opponents.flatMap((player, index) =>
    player.out ? [] : [{ seat: (index + 1) as PlayerIndex, opponent: player }],
  );
  const shown = active.find(({ seat }) => seat === picked) ?? active[0];

  return (
    <div className={styles.board} data-group={group || undefined}>
      {/* Of a fixed height, so that nothing in it moves the piles. */}
      <div className={styles.above} data-above data-flip={flip || undefined}>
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
              <GameName mode={view.mode} race={view.race} anytime={view.relaxed === true} short /> ·
              Hand {view.handNumber}
            </h1>
            <p className={styles.headerPoints}>
              {group
                ? !view.race && `You ${view.you.points} pts`
                : view.race
                  ? `You ${view.you.milestone - 1} · ${firstName(opponent.name)} ${opponent.milestone - 1}`
                  : `You ${view.you.points} pts · ${firstName(opponent.name)} ${opponent.points} pts`}
            </p>
          </div>
          <FlipStatus side={view.side} lastEvent={view.moveError ?? view.lastEvent} />
          <TableMenu
            waits={view.opponents.every(({ bot }) => bot) || view.relaxed || view.you.out}
            severalDays={view.relaxed}
            help={({ item }) => (
              <>
                <MilestoneHelp mode={view.mode} itemClass={item} />
                {/* A race has no points. */}
                {!view.race && <PointsHelp mode={view.mode} className={menuStyles.points} />}
              </>
            )}
          />
          <ConnectionBanner />
          <ConnectionNotice className={styles.headerNotice} />
        </header>

        {group ? (
          <>
            <Opponents
              hitting={props.hitting}
              shown={flip ? shown?.seat : undefined}
              onShow={flip ? setPicked : undefined}
              under={(seat) =>
                seat === shown?.seat && <OtherSide opponent={shown.opponent} narrow />
              }
            />
            {!sizes.wide && flip && shown !== undefined && <OtherSide opponent={shown.opponent} />}
          </>
        ) : (
          <Duel hitting={props.hitting} />
        )}
      </div>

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
            {flip && (
              <span
                className={`${styles.pileLabel} ${styles.pileHint}`}
                data-empty={view.drawTopOtherSide === null || undefined}
              >
                other side shown
              </span>
            )}
            <DrawMark source="pile" />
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
            <DrawMark source="discard" />
          </div>
          {view.lastEvent !== null && <span className={styles.srOnly}>{view.lastEvent}</span>}
        </section>

        {props.right !== undefined && <div className={styles.beside}>{props.right}</div>}
      </div>

      {view.recap !== undefined && (!group || sizes.wide) && (
        <p className={styles.recap}>{view.recap}</p>
      )}

      {props.below}
    </div>
  );
}
